import { describe, expect, it } from "vitest";

import {
  EntityType,
  accountMappingKey,
  balanceSnapshotKey,
  dailySummaryKey,
  entityTypeFromKey,
  expectedDepositKey,
  goalConfigKey,
  parseAccountMappingKey,
  parseBalanceSnapshotKey,
  parseDailySummaryKey,
  parseExpectedDepositKey,
  parseGoalConfigKey,
} from "./keys";

describe("DynamoDB keys", () => {
  it("round-trips account mapping keys", () => {
    const key = accountMappingKey("act/checking:1");
    expect(key).toEqual({
      PK: "CONFIG#ACCOUNTS",
      SK: "ACCOUNT#act/checking:1",
      entityType: EntityType.AccountMapping,
    });
    expect(parseAccountMappingKey(key)).toEqual({ accountId: "act/checking:1" });
    expect(entityTypeFromKey(key)).toBe("ACCOUNT_MAPPING");
  });

  it("round-trips goal keys", () => {
    const key = goalConfigKey("house-2028");
    expect(key).toEqual({
      PK: "CONFIG#GOALS",
      SK: "GOAL#house-2028",
      entityType: EntityType.GoalConfig,
    });
    expect(parseGoalConfigKey(key)).toEqual({ goalId: "house-2028" });
    expect(entityTypeFromKey(key)).toBe("GOAL_CONFIG");
  });

  it("round-trips expected deposit keys", () => {
    const key = expectedDepositKey("chk-a");
    expect(key).toEqual({
      PK: "CONFIG#DEPOSITS",
      SK: "DEPOSIT#chk-a",
      entityType: EntityType.ExpectedDeposit,
    });
    expect(parseExpectedDepositKey(key)).toEqual({ accountId: "chk-a" });
    expect(entityTypeFromKey(key)).toBe("EXPECTED_DEPOSIT");
  });

  it("round-trips daily balance snapshots, including leap day", () => {
    const key = balanceSnapshotKey("act-1", "2024-02-29");
    expect(key).toEqual({
      PK: "ACCOUNT#act-1",
      SK: "DATE#2024-02-29",
      entityType: EntityType.BalanceSnapshot,
    });
    expect(parseBalanceSnapshotKey(key)).toEqual({ accountId: "act-1", date: "2024-02-29" });
    expect(entityTypeFromKey(key)).toBe("BALANCE_SNAPSHOT");
  });

  it("round-trips daily bucket summaries", () => {
    const key = dailySummaryKey("2026-11-28");
    expect(key).toEqual({
      PK: "SUMMARY#DAILY",
      SK: "DATE#2026-11-28",
      entityType: EntityType.DailyBucketSummary,
    });
    expect(parseDailySummaryKey(key)).toEqual({ date: "2026-11-28" });
    expect(entityTypeFromKey(key)).toBe("DAILY_BUCKET_SUMMARY");
  });

  it("rejects empty ids, hash characters, and impossible dates", () => {
    expect(() => accountMappingKey("")).toThrow(/accountId/);
    expect(() => goalConfigKey("house#1")).toThrow(/goalId/);
    expect(() => balanceSnapshotKey("act-1", "2023-02-29")).toThrow(/Invalid date/);
    expect(() => dailySummaryKey("2026-11-31")).toThrow(/Invalid date/);
    expect(() => parseBalanceSnapshotKey({ PK: "CONFIG#ACCOUNTS", SK: "DATE#2024-01-01" })).toThrow(/snapshot PK/);
    expect(() => entityTypeFromKey({ PK: "OTHER", SK: "DATE#2024-01-01" })).toThrow(/Unrecognized/);
  });
});
