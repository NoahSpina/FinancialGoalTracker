import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { describe, expect, it } from "vitest";
import { DashboardResponseSchema } from "@goal-tracker/shared";

import { handleRequest } from "../src/handler.js";
import {
  apiEvent,
  buildDailySummaries,
  commandInput,
  createRecordingDocClient,
  createTestLogger,
  type RecordedCommand,
} from "./helpers.js";

const FIXED_NOW = new Date("2026-11-28T17:30:00.000Z");
const AS_OF_DATE = "2026-11-28";

const baseEnv = { tableName: "goal-tracker" };

const houseGoal = {
  goalId: "house-2028",
  bucket: "house" as const,
  name: "House Fund",
  targetCents: 10_000_000,
  targetDate: "2028-06-01",
};

const travelGoal = {
  goalId: "travel-2027",
  bucket: "travel" as const,
  name: "Travel",
  targetCents: 500_000,
  targetDate: "2027-08-01",
};

const jwtSub = "cognito-sub-abc";

function authedEvent(routeKey: string, overrides?: Parameters<typeof apiEvent>[1]) {
  return apiEvent(routeKey, {
    headers: {
      authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.secret.payload",
    },
    requestContext: {
      ...apiEvent(routeKey).requestContext,
      authorizer: {
        jwt: {
          claims: { sub: jwtSub },
        },
      },
    } as APIGatewayProxyEventV2["requestContext"],
    ...overrides,
  });
}

describe("handleRequest", () => {
  it("GET /health returns 200 without DynamoDB calls", async () => {
    const commands: RecordedCommand[] = [];
    const response = await handleRequest(apiEvent("GET /health"), {
      docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body ?? "")).toEqual({
      status: "ok",
      service: "goal-tracker-api",
    });
    expect(commands).toHaveLength(0);
  });

  it("GET /dashboard happy path validates schema and sets Cache-Control", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 100, 3_000_000, 5_000);
    const snapshots = new Map([
      [
        "chk-a",
        [
          {
            accountId: "chk-a",
            owner: "partner_a" as const,
            bucket: "checking" as const,
            date: "2026-11-10",
            balanceCents: 100_000,
            syncedAt: "2026-11-10T12:00:00.000Z",
          },
          {
            accountId: "chk-a",
            owner: "partner_a" as const,
            bucket: "checking" as const,
            date: "2026-11-22",
            balanceCents: 100_000,
            syncedAt: "2026-11-22T12:00:00.000Z",
          },
        ],
      ],
    ]);

    const commands: RecordedCommand[] = [];
    const response = await handleRequest(authedEvent("GET /dashboard"), {
      docClient: createRecordingDocClient(
        {
          goals: [houseGoal, travelGoal],
          accountMappings: [
            {
              accountId: "chk-a",
              owner: "partner_a",
              bucket: "checking",
              displayName: "A Checking",
              active: true,
            },
          ],
          deposits: [
            {
              accountId: "chk-a",
              expectedAmountCents: 250_000,
              cadence: "biweekly",
              nextExpectedDate: "2026-11-20",
              graceDays: 2,
            },
          ],
          summaries,
          snapshotsByAccount: snapshots,
        },
        { onCommand: (c) => commands.push(c) },
      ),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers?.["Cache-Control"]).toBe("no-store");
    const body = DashboardResponseSchema.parse(JSON.parse(response.body ?? ""));
    expect(body.goals).toHaveLength(2);
    expect(body.velocity90d.elapsedDays).toBeGreaterThan(0);
    expect(body.delta7d.deltaCents).not.toBeNull();
    expect(body.missingDepositAlerts).toHaveLength(1);
    expect(body.history).toHaveLength(90);

    const accountQueries = commands.filter(
      (c) => c.name === "QueryCommand" && (commandInput(c).ExpressionAttributeValues as Record<string, string>)?.[":pk"]?.startsWith("ACCOUNT#"),
    );
    expect(accountQueries).toHaveLength(1);
  });

  it("GET /dashboard ?days=30 slices history but keeps 90-day velocity", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 100, 2_000_000, 4_000);

    const response30 = await handleRequest(
      apiEvent("GET /dashboard", { rawQueryString: "days=30", queryStringParameters: { days: "30" } }),
      {
        docClient: createRecordingDocClient({ goals: [houseGoal], summaries }),
        logger: createTestLogger(),
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );
    const response90 = await handleRequest(apiEvent("GET /dashboard"), {
      docClient: createRecordingDocClient({ goals: [houseGoal], summaries }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    const body30 = DashboardResponseSchema.parse(JSON.parse(response30.body ?? ""));
    const body90 = DashboardResponseSchema.parse(JSON.parse(response90.body ?? ""));
    expect(body30.history).toHaveLength(30);
    expect(body30.velocity90d.netCents).toBe(body90.velocity90d.netCents);
  });

  it.each(["0", "999", "abc"] as const)("GET /dashboard rejects days=%s with 400", async (days) => {
    const commands: RecordedCommand[] = [];
    const response = await handleRequest(
      apiEvent("GET /dashboard", { rawQueryString: `days=${days}`, queryStringParameters: { days } }),
      {
        docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
        logger: createTestLogger(),
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body ?? "")).toEqual({ error: "Invalid days parameter" });
    expect(commands).toHaveLength(0);
  });

  it("GET /dashboard empty table returns valid empty state", async () => {
    const response = await handleRequest(apiEvent("GET /dashboard"), {
      docClient: createRecordingDocClient({ goals: [houseGoal] }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    const body = DashboardResponseSchema.parse(JSON.parse(response.body ?? ""));
    expect(body.combinedTotalCents).toBe(0);
    expect(body.history).toEqual([]);
    expect(body.syncStatus.lastSyncDate).toBeNull();
    expect(body.goals[0]?.percentComplete).toBe(0);
  });

  it("PUT /goals writes goal and returns 200", async () => {
    const commands: RecordedCommand[] = [];
    const logger = createTestLogger();
    const goal = { ...houseGoal, notes: "Down payment" };

    const response = await handleRequest(
      authedEvent("PUT /goals", { body: JSON.stringify(goal) }),
      {
        docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
        logger,
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );

    expect(response.statusCode).toBe(200);
    const put = commands.find((c) => c.name === "PutCommand");
    expect(put).toBeDefined();
    const item = commandInput(put!).Item as Record<string, string>;
    expect(item.PK).toBe("CONFIG#GOALS");
    expect(item.SK).toBe("GOAL#house-2028");
    expect(logger.lines.some((l) => l.payload.event === "goal.upserted" && l.payload.sub === jwtSub)).toBe(true);
  });

  it("PUT /goals rejects malformed JSON without writes", async () => {
    const commands: RecordedCommand[] = [];
    const response = await handleRequest(authedEvent("PUT /goals", { body: "not-json" }), {
      docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });
    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body ?? "")).toEqual({ error: "Invalid JSON body" });
    expect(commands.some((c) => c.name === "PutCommand")).toBe(false);
  });

  it.each([
    ["hash goalId", { ...houseGoal, goalId: "bad#id" }],
    ["negative target", { ...houseGoal, targetCents: -1 }],
    ["invalid targetDate", { ...houseGoal, targetDate: "2028-13-40" }],
  ] as const)("PUT /goals rejects %s", async (_label, payload) => {
    const commands: RecordedCommand[] = [];
    const response = await handleRequest(authedEvent("PUT /goals", { body: JSON.stringify(payload) }), {
      docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });
    expect(response.statusCode).toBe(400);
    expect(commands.some((c) => c.name === "PutCommand")).toBe(false);
  });

  it("DELETE /goals/{goalId} deletes the item", async () => {
    const commands: RecordedCommand[] = [];
    const logger = createTestLogger();
    const response = await handleRequest(
      authedEvent("DELETE /goals/{goalId}", { pathParameters: { goalId: "house-2028" } }),
      {
        docClient: createRecordingDocClient({ goals: [houseGoal] }, { onCommand: (c) => commands.push(c) }),
        logger,
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body ?? "")).toEqual({ deleted: true, goalId: "house-2028" });
    const del = commands.find((c) => c.name === "DeleteCommand");
    expect((commandInput(del!).Key as { SK: string }).SK).toBe("GOAL#house-2028");
    expect(logger.lines.some((l) => l.payload.event === "goal.deleted")).toBe(true);
  });

  it("DELETE /goals/{goalId} rejects # in goalId", async () => {
    const commands: RecordedCommand[] = [];
    const response = await handleRequest(
      authedEvent("DELETE /goals/{goalId}", { pathParameters: { goalId: "bad%23id" } }),
      {
        docClient: createRecordingDocClient({}, { onCommand: (c) => commands.push(c) }),
        logger: createTestLogger(),
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );
    expect(response.statusCode).toBe(400);
    expect(commands.some((c) => c.name === "DeleteCommand")).toBe(false);
  });

  it("returns 404 for unknown routes", async () => {
    const response = await handleRequest(apiEvent("GET /nope"), {
      docClient: createRecordingDocClient({}),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });
    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body ?? "")).toEqual({ error: "Not found" });
  });

  it("returns generic 500 on unexpected DynamoDB errors", async () => {
    const response = await handleRequest(apiEvent("GET /dashboard"), {
      docClient: createRecordingDocClient({}, { failOnSend: new Error("DynamoDB timeout creds=secret") }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });
    expect(response.statusCode).toBe(500);
    const body = response.body ?? "";
    expect(JSON.parse(body)).toEqual({ error: "Internal server error" });
    expect(body).not.toContain("DynamoDB");
    expect(body).not.toContain("secret");
  });

  it("never logs Authorization headers or JWT values", async () => {
    const token = "Bearer super-secret-jwt-value";
    const logger = createTestLogger();
    await handleRequest(
      authedEvent("PUT /goals", {
        body: JSON.stringify(houseGoal),
        headers: { authorization: token },
      }),
      {
        docClient: createRecordingDocClient({}),
        logger,
        now: () => FIXED_NOW,
        env: baseEnv,
      },
    );

    const serialized = JSON.stringify(logger.lines);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain("super-secret-jwt-value");
    expect(serialized).toContain(jwtSub);
  });
});