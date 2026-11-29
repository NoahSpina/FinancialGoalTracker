import { describe, expect, it } from "vitest";

import {
  AccountMappingSchema,
  BalanceSnapshotSchema,
  BucketEnum,
  DashboardResponseSchema,
  ExpectedDepositSchema,
  GoalConfigSchema,
  OwnerEnum,
  WeeklyDigestDataSchema,
  type AccountMapping,
  type BalanceSnapshot,
  type DashboardResponse,
  type GoalConfig,
  type WeeklyDigestData,
} from "./domain";

describe("domain enums and config", () => {
  it("accepts the bucket and owner sets", () => {
    expect(BucketEnum.parse("house")).toBe("house");
    expect(BucketEnum.safeParse("yacht").success).toBe(false);
    expect(OwnerEnum.safeParse("partner_c").success).toBe(false);
  });

  it("parses an account mapping", () => {
    const mapping: AccountMapping = {
      accountId: "act-1",
      owner: "partner_a",
      bucket: "house",
      displayName: "A Savings",
      active: true,
    };
    expect(AccountMappingSchema.parse(mapping)).toEqual(mapping);
  });

  it("parses a balance snapshot and keeps available balance optional", () => {
    const snapshot: BalanceSnapshot = {
      accountId: "act-1",
      owner: "joint",
      bucket: "travel",
      date: "2026-11-28",
      balanceCents: 123_456,
      syncedAt: "2026-11-28T15:04:00.000Z",
    };
    expect(BalanceSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(
      BalanceSnapshotSchema.parse({ ...snapshot, availableBalanceCents: 120_000 }).availableBalanceCents,
    ).toBe(120_000);
    expect(BalanceSnapshotSchema.safeParse({ ...snapshot, date: "2026-02-30" }).success).toBe(false);
  });

  it("defaults grace days to 2 and keeps an explicit 0", () => {
    const parsed = ExpectedDepositSchema.parse({
      accountId: "act-1",
      expectedAmountCents: 250_000,
      cadence: "biweekly",
      nextExpectedDate: "2026-12-04",
    });
    expect(parsed.graceDays).toBe(2);
    expect(
      ExpectedDepositSchema.parse({
        accountId: "act-1",
        expectedAmountCents: 250_000,
        cadence: "semimonthly",
        nextExpectedDate: "2026-12-15",
        graceDays: 0,
      }).graceDays,
    ).toBe(0);
    expect(ExpectedDepositSchema.safeParse({ ...parsed, cadence: "weekly" }).success).toBe(false);
    expect(ExpectedDepositSchema.safeParse({ ...parsed, expectedAmountCents: 0 }).success).toBe(false);
  });

  it("parses a goal and allows notes to be omitted", () => {
    const goal: GoalConfig = {
      goalId: "house-2028",
      bucket: "house",
      name: "House",
      targetCents: 8_000_000,
      targetDate: "2028-06-01",
    };
    expect(GoalConfigSchema.parse(goal)).toEqual(goal);
    expect(GoalConfigSchema.parse({ ...goal, notes: "Down payment" }).notes).toBe("Down payment");
    expect(GoalConfigSchema.safeParse({ ...goal, targetCents: -1 }).success).toBe(false);
    expect(GoalConfigSchema.safeParse({ ...goal, targetDate: "2028-13-01" }).success).toBe(false);
    expect(GoalConfigSchema.safeParse({ ...goal, goalId: "house#bad" }).success).toBe(false);
  });
});

describe("view models", () => {
  const digest: WeeklyDigestData = {
    asOfDate: "2026-11-28",
    combinedBucketTotals: [
      { bucket: "house", totalCents: 2_500_000 },
      { bucket: "travel", totalCents: 400_000 },
    ],
    combinedTotalCents: 2_900_000,
    delta7d: { deltaCents: 50_000, deltaPercent: 1.75 },
    delta30d: { deltaCents: null, deltaPercent: null },
    velocity90d: {
      windowDays: 90,
      elapsedDays: 90,
      netCents: 270_000,
      averageDailyCents: 3000,
      monthlyCents: 3000 * 30.4375,
    },
    goals: [
      {
        goalId: "house-2028",
        name: "House",
        bucket: "house",
        currentCents: 2_500_000,
        targetCents: 8_000_000,
        percentComplete: 31.3,
        remainingCents: 5_500_000,
        isComplete: false,
        targetDate: "2028-06-01",
        projectedCompletionDate: "2028-04-12",
        daysRemaining: 501,
        projectionStatus: "on_track",
        delta7d: { deltaCents: 40_000, deltaPercent: 1.6 },
        delta30d: { deltaCents: 150_000, deltaPercent: 6.4 },
        velocity90d: {
          windowDays: 90,
          elapsedDays: 90,
          netCents: 200_000,
          averageDailyCents: 2222.22,
          monthlyCents: 2222.22 * 30.4375,
        },
      },
    ],
    missingDepositAlerts: [
      {
        accountId: "chk-a",
        owner: "partner_a",
        displayName: "A Checking",
        cadence: "biweekly",
        expectedAmountCents: 250_000,
        expectedDate: "2026-11-20",
        graceDays: 2,
        graceDeadline: "2026-11-22",
        observedIncreaseCents: 0,
      },
    ],
  };

  it("parses a weekly digest view model", () => {
    expect(WeeklyDigestDataSchema.parse(digest)).toEqual(digest);
    expect(WeeklyDigestDataSchema.safeParse({ ...digest, velocity90d: { ...digest.velocity90d, windowDays: 30 } }).success).toBe(
      false,
    );
  });

  it("parses a dashboard response", () => {
    const dashboard: DashboardResponse = {
      asOfDate: "2026-11-28",
      totals: digest.combinedBucketTotals,
      combinedTotalCents: digest.combinedTotalCents,
      delta7d: digest.delta7d,
      delta30d: digest.delta30d,
      velocity90d: digest.velocity90d,
      goals: [
        {
          goalId: "travel-2027",
          name: "Travel",
          bucket: "travel",
          currentCents: 400_000,
          targetCents: 400_000,
          percentComplete: 100,
          remainingCents: 0,
          isComplete: true,
          targetDate: "2027-08-01",
          projectedCompletionDate: "2026-11-28",
          daysRemaining: 0,
          projectionStatus: "complete",
          delta7d: { deltaCents: 5_000, deltaPercent: 1.25 },
          delta30d: { deltaCents: 20_000, deltaPercent: 5.3 },
          velocity90d: {
            windowDays: 90,
            elapsedDays: 90,
            netCents: 80_000,
            averageDailyCents: 888.89,
            monthlyCents: 888.89 * 30.4375,
          },
        },
      ],
      missingDepositAlerts: digest.missingDepositAlerts,
      history: [
        {
          date: "2026-11-27",
          buckets: [{ bucket: "house", totalCents: 2_460_000 }],
          combinedTotalCents: 2_860_000,
        },
        {
          date: "2026-11-28",
          buckets: digest.combinedBucketTotals,
          combinedTotalCents: 2_900_000,
        },
      ],
      syncStatus: {
        lastSyncedAt: "2026-11-28T15:04:00.000Z",
        lastSyncDate: "2026-11-28",
        ok: true,
        accountsSynced: 4,
        accountsExpected: 4,
        errors: [],
      },
    };

    expect(DashboardResponseSchema.parse(dashboard)).toEqual(dashboard);
  });
});
