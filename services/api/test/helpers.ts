import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import type {
  AccountMapping,
  BalanceSnapshot,
  DailyBucketPoint,
  ExpectedDeposit,
  GoalConfig,
} from "@goal-tracker/shared";

import type { Logger } from "../src/logger.js";

export interface RecordedCommand {
  name: string;
  input: unknown;
}

export function createTestLogger(): Logger & {
  lines: Array<{ level: string; payload: Record<string, unknown> }>;
} {
  const lines: Array<{ level: string; payload: Record<string, unknown> }> = [];
  return {
    lines,
    info(payload) {
      lines.push({ level: "info", payload });
    },
    warn(payload) {
      lines.push({ level: "warn", payload });
    },
    error(payload) {
      lines.push({ level: "error", payload });
    },
  };
}

export interface ApiTableState {
  goals?: GoalConfig[];
  accountMappings?: AccountMapping[];
  deposits?: ExpectedDeposit[];
  summaries?: DailyBucketPoint[];
  snapshotsByAccount?: Map<string, BalanceSnapshot[]>;
}

export function createRecordingDocClient(
  state: ApiTableState,
  options?: {
    onCommand?: (command: RecordedCommand) => void;
    failOnSend?: Error;
  },
): Pick<DynamoDBDocumentClient, "send"> {
  return {
    async send(command) {
      if (options?.failOnSend !== undefined) {
        throw options.failOnSend;
      }
      const typed = command as { constructor: { name: string }; input?: Record<string, unknown> };
      const name = typed.constructor.name;
      const input = typed.input ?? {};
      options?.onCommand?.({ name, input });

      if (name === "PutCommand") {
        const item = input.Item as GoalConfig & { PK: string; SK: string };
        const existing = state.goals ?? [];
        const goal: GoalConfig = {
          goalId: item.goalId,
          bucket: item.bucket,
          name: item.name,
          targetCents: item.targetCents,
          targetDate: item.targetDate,
        };
        if (item.notes !== undefined) {
          goal.notes = item.notes;
        }
        const index = existing.findIndex((g) => g.goalId === goal.goalId);
        if (index >= 0) {
          existing[index] = goal;
        } else {
          existing.push(goal);
        }
        state.goals = existing;
        return {};
      }

      if (name === "DeleteCommand") {
        const key = input.Key as { PK: string; SK: string };
        const goalId = key.SK?.slice("GOAL#".length);
        state.goals = (state.goals ?? []).filter((g) => g.goalId !== goalId);
        return {};
      }

      if (name !== "QueryCommand") {
        return {};
      }

      const values = input.ExpressionAttributeValues as Record<string, string> | undefined;
      const pk = values?.[":pk"];

      if (pk === "CONFIG#GOALS") {
        return {
          Items: (state.goals ?? []).map((goal) => ({
            PK: "CONFIG#GOALS",
            SK: `GOAL#${goal.goalId}`,
            entityType: "GOAL_CONFIG",
            ...goal,
          })),
        };
      }

      if (pk === "CONFIG#ACCOUNTS") {
        return {
          Items: (state.accountMappings ?? []).map((mapping) => ({
            PK: "CONFIG#ACCOUNTS",
            SK: `ACCOUNT#${mapping.accountId}`,
            entityType: "ACCOUNT_MAPPING",
            ...mapping,
          })),
        };
      }

      if (pk === "CONFIG#DEPOSITS") {
        return {
          Items: (state.deposits ?? []).map((deposit) => ({
            PK: "CONFIG#DEPOSITS",
            SK: `DEPOSIT#${deposit.accountId}`,
            entityType: "EXPECTED_DEPOSIT",
            ...deposit,
          })),
        };
      }

      if (pk === "SUMMARY#DAILY") {
        const start = values?.[":start"]?.slice("DATE#".length) ?? "";
        const end = values?.[":end"]?.slice("DATE#".length) ?? "";
        const items = (state.summaries ?? []).filter((row) => row.date >= start && row.date <= end);
        return {
          Items: items.map((summary) => ({
            PK: "SUMMARY#DAILY",
            SK: `DATE#${summary.date}`,
            entityType: "DAILY_BUCKET_SUMMARY",
            ...summary,
          })),
        };
      }

      if (pk?.startsWith("ACCOUNT#")) {
        const accountId = pk.slice("ACCOUNT#".length);
        const start = values?.[":start"]?.slice("DATE#".length) ?? "";
        const end = values?.[":end"]?.slice("DATE#".length) ?? "";
        const snapshots = state.snapshotsByAccount?.get(accountId) ?? [];
        const items = snapshots.filter((row) => row.date >= start && row.date <= end);
        return {
          Items: items.map((snapshot) => ({
            PK: pk,
            SK: `DATE#${snapshot.date}`,
            entityType: "BALANCE_SNAPSHOT",
            ...snapshot,
          })),
        };
      }

      return { Items: [] };
    },
  } as Pick<DynamoDBDocumentClient, "send">;
}

export function apiEvent(
  routeKey: string,
  overrides?: Partial<APIGatewayProxyEventV2>,
): APIGatewayProxyEventV2 {
  const method = routeKey.split(" ")[0] ?? "GET";
  const path = routeKey.includes("{goalId}")
    ? `/goals/${overrides?.pathParameters?.goalId ?? "placeholder"}`
    : routeKey.slice(method.length + 1);
  return {
    version: "2.0",
    routeKey,
    rawPath: path,
    rawQueryString: "",
    headers: {},
    requestContext: {
      accountId: "123456789012",
      apiId: "api-id",
      domainName: "api.example.com",
      domainPrefix: "api",
      http: {
        method,
        path,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "req-id",
      routeKey,
      stage: "$default",
      time: "28/Nov/2026:00:00:00 +0000",
      timeEpoch: 1_764_000_000_000,
    } as APIGatewayProxyEventV2["requestContext"],
    isBase64Encoded: false,
    ...overrides,
  };
}

export function buildDailySummaries(
  endDate: string,
  days: number,
  houseCentsStart: number,
  dailyHouseGain: number,
): DailyBucketPoint[] {
  const points: DailyBucketPoint[] = [];
  let house = houseCentsStart;
  const endEpoch = isoToDay(endDate);
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const epoch = endEpoch - offset;
    const date = dayToIso(epoch);
    points.push({
      date,
      buckets: [
        { bucket: "house", totalCents: house },
        { bucket: "travel", totalCents: 50_000 },
        { bucket: "emergency", totalCents: 100_000 },
        { bucket: "checking", totalCents: 25_000 },
        { bucket: "retirement", totalCents: 500_000 },
      ],
      combinedTotalCents: house + 50_000 + 100_000 + 25_000 + 500_000,
    });
    house += dailyHouseGain;
  }
  return points;
}

function isoToDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return civilToEpochDay(y!, m!, d!);
}

function dayToIso(epochDay: number): string {
  const { year, month, day } = epochDayToCivil(epochDay);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function civilToEpochDay(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month <= 2 ? month + 9 : month - 3;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function epochDayToCivil(epochDay: number): { year: number; month: number; day: number } {
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = month <= 2 ? y + 1 : y;
  return { year, month, day };
}

export function commandInput(entry: RecordedCommand): Record<string, unknown> {
  return entry.input as Record<string, unknown>;
}