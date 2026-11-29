import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { GoalConfigSchema, addIsoDays, toNYDateString } from "@goal-tracker/shared";

import { assembleDashboard } from "./assemble.js";
import {
  deleteGoal,
  getAccountMappings,
  getDailySummaries,
  getExpectedDeposits,
  getGoals,
  getRecentAccountSnapshots,
  putGoal,
} from "./db.js";
import { jsonResponse } from "./http.js";
import type { Logger } from "./logger.js";

const DEFAULT_HISTORY_DAYS = 90;
const MIN_HISTORY_DAYS = 7;
const MAX_HISTORY_DAYS = 365;
const METRICS_FLOOR_DAYS = 95;

export interface ApiEnv {
  tableName: string;
}

export interface ApiDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  logger: Logger;
  now: () => Date;
  env: ApiEnv;
}

function routeKey(event: APIGatewayProxyEventV2): string {
  return event.routeKey || `${event.requestContext.http.method} ${event.rawPath}`;
}

function cognitoSub(event: APIGatewayProxyEventV2): string | undefined {
  const authorizer = (
    event.requestContext as APIGatewayProxyEventV2["requestContext"] & {
      authorizer?: { jwt?: { claims?: Record<string, unknown> } };
    }
  ).authorizer;
  const sub = authorizer?.jwt?.claims?.sub;
  return typeof sub === "string" ? sub : undefined;
}

function parseHistoryDays(raw: string | undefined): number | "invalid" {
  if (raw === undefined || raw.length === 0) {
    return DEFAULT_HISTORY_DAYS;
  }
  if (!/^\d+$/.test(raw)) {
    return "invalid";
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < MIN_HISTORY_DAYS || value > MAX_HISTORY_DAYS) {
    return "invalid";
  }
  return value;
}

export async function handleRequest(
  event: APIGatewayProxyEventV2,
  deps: ApiDeps,
): Promise<APIGatewayProxyStructuredResultV2> {
  const key = routeKey(event);

  try {
    switch (key) {
      case "GET /health":
        return jsonResponse(200, { status: "ok", service: "goal-tracker-api" });
      case "GET /dashboard":
        return await handleDashboard(event, deps);
      case "PUT /goals":
        return await handlePutGoal(event, deps);
      case "DELETE /goals/{goalId}":
        return await handleDeleteGoal(event, deps);
      default:
        return jsonResponse(404, { error: "Not found" });
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    const message = error instanceof Error ? error.message : String(error);
    deps.logger.error({ event: "api.unhandled", routeKey: key, name, message });
    const isPrivate = key !== "GET /health";
    return jsonResponse(500, { error: "Internal server error" }, { private: isPrivate });
  }
}

async function handleDashboard(
  event: APIGatewayProxyEventV2,
  deps: ApiDeps,
): Promise<APIGatewayProxyStructuredResultV2> {
  const historyDays = parseHistoryDays(event.queryStringParameters?.days);
  if (historyDays === "invalid") {
    return jsonResponse(400, { error: "Invalid days parameter" }, { private: true });
  }

  const asOfDate = toNYDateString(deps.now());
  const queryDays = Math.max(historyDays, METRICS_FLOOR_DAYS);
  const windowStart = addIsoDays(asOfDate, -(queryDays - 1));

  const [goalsLoad, mappingsLoad, depositsLoad, summariesLoad] = await Promise.all([
    getGoals(deps.docClient, deps.env.tableName),
    getAccountMappings(deps.docClient, deps.env.tableName),
    getExpectedDeposits(deps.docClient, deps.env.tableName),
    getDailySummaries(deps.docClient, deps.env.tableName, windowStart, asOfDate),
  ]);

  for (const rejected of [
    ...goalsLoad.rejected,
    ...mappingsLoad.rejected,
    ...depositsLoad.rejected,
    ...summariesLoad.rejected,
  ]) {
    deps.logger.warn({ event: "api.invalid_item", pk: rejected.PK, sk: rejected.SK });
  }

  const snapshotsByAccount = new Map<string, Awaited<ReturnType<typeof getRecentAccountSnapshots>>["items"]>();
  for (const deposit of depositsLoad.items) {
    const snapshotStart = addIsoDays(deposit.nextExpectedDate, -14);
    const load = await getRecentAccountSnapshots(
      deps.docClient,
      deps.env.tableName,
      deposit.accountId,
      snapshotStart,
      asOfDate,
    );
    for (const rejected of load.rejected) {
      deps.logger.warn({ event: "api.invalid_item", pk: rejected.PK, sk: rejected.SK });
    }
    snapshotsByAccount.set(deposit.accountId, load.items);
  }

  const dashboard = assembleDashboard({
    summaries: summariesLoad.items,
    goals: goalsLoad.items,
    deposits: depositsLoad.items,
    accountMappings: mappingsLoad.items,
    snapshotsByAccount,
    now: deps.now(),
    historyDays,
  });

  return jsonResponse(200, dashboard, { private: true });
}

async function handlePutGoal(
  event: APIGatewayProxyEventV2,
  deps: ApiDeps,
): Promise<APIGatewayProxyStructuredResultV2> {
  if (event.body === undefined || event.body.length === 0) {
    return jsonResponse(400, { error: "Invalid JSON body" }, { private: true });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(event.body);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON body" }, { private: true });
  }

  const validated = GoalConfigSchema.safeParse(parsedBody);
  if (!validated.success) {
    const issues = validated.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    return jsonResponse(400, { error: "Invalid goal", issues }, { private: true });
  }

  await putGoal(deps.docClient, deps.env.tableName, validated.data);

  const sub = cognitoSub(event);
  deps.logger.info({
    event: "goal.upserted",
    goalId: validated.data.goalId,
    ...(sub !== undefined ? { sub } : {}),
  });

  return jsonResponse(200, validated.data, { private: true });
}

async function handleDeleteGoal(
  event: APIGatewayProxyEventV2,
  deps: ApiDeps,
): Promise<APIGatewayProxyStructuredResultV2> {
  const rawGoalId = event.pathParameters?.goalId;
  if (rawGoalId === undefined || rawGoalId.length === 0) {
    return jsonResponse(400, { error: "Invalid goalId" }, { private: true });
  }

  let goalId: string;
  try {
    goalId = decodeURIComponent(rawGoalId);
  } catch {
    return jsonResponse(400, { error: "Invalid goalId" }, { private: true });
  }

  const validated = GoalConfigSchema.shape.goalId.safeParse(goalId);
  if (!validated.success) {
    return jsonResponse(400, { error: "Invalid goalId" }, { private: true });
  }

  await deleteGoal(deps.docClient, deps.env.tableName, validated.data);

  const sub = cognitoSub(event);
  deps.logger.info({
    event: "goal.deleted",
    goalId: validated.data,
    ...(sub !== undefined ? { sub } : {}),
  });

  return jsonResponse(200, { deleted: true, goalId: validated.data }, { private: true });
}