import { describe, expect, it } from "vitest";

import type { BalanceSnapshot, ExpectedDeposit } from "../schemas/domain";
import {
  AVERAGE_DAYS_PER_MONTH,
  calculateGoalProgress,
  calculatePeriodDelta,
  calculateRollingVelocity,
  detectMissingDeposit,
  projectCompletionDate,
} from "./projections";

describe("calculateGoalProgress", () => {
  it("returns zero progress for an empty balance", () => {
    expect(calculateGoalProgress(0, 10_000)).toEqual({
      percentComplete: 0,
      remainingCents: 10_000,
      isComplete: false,
    });
  });

  it("rounds a partial goal to one decimal", () => {
    expect(calculateGoalProgress(5_000, 10_000)).toEqual({
      percentComplete: 50,
      remainingCents: 5_000,
      isComplete: false,
    });
    expect(calculateGoalProgress(1, 3).percentComplete).toBe(33.3);
    expect(calculateGoalProgress(2, 3).percentComplete).toBe(66.7);
  });

  it("clamps over-funded goals at 100%", () => {
    expect(calculateGoalProgress(15_000, 10_000)).toEqual({
      percentComplete: 100,
      remainingCents: 0,
      isComplete: true,
    });
  });

  it("treats a negative balance as no progress and a larger remainder", () => {
    expect(calculateGoalProgress(-100, 1_000)).toEqual({
      percentComplete: 0,
      remainingCents: 1_100,
      isComplete: false,
    });
  });

  it("handles a zero target", () => {
    expect(calculateGoalProgress(0, 0)).toEqual({
      percentComplete: 100,
      remainingCents: 0,
      isComplete: true,
    });
    expect(calculateGoalProgress(50, 0)).toEqual({
      percentComplete: 100,
      remainingCents: 0,
      isComplete: true,
    });
    expect(calculateGoalProgress(-100, 0)).toEqual({
      percentComplete: 0,
      remainingCents: 100,
      isComplete: false,
    });
  });

  it("rejects a negative target and non-integer cents", () => {
    expect(() => calculateGoalProgress(0, -1)).toThrow(/targetCents/);
    expect(() => calculateGoalProgress(1.5, 10)).toThrow(/currentCents/);
  });
});

describe("calculatePeriodDelta", () => {
  it("returns the cent delta and percent change", () => {
    expect(calculatePeriodDelta(150, 100)).toEqual({ deltaCents: 50, deltaPercent: 50 });
    expect(calculatePeriodDelta(50, 100)).toEqual({ deltaCents: -50, deltaPercent: -50 });
    expect(calculatePeriodDelta(50, -100)).toEqual({ deltaCents: 150, deltaPercent: -150 });
  });

  it("returns nulls when there is no prior observation", () => {
    expect(calculatePeriodDelta(100, null)).toEqual({ deltaCents: null, deltaPercent: null });
  });

  it("keeps the cent delta and drops the percent when the prior total is zero", () => {
    expect(calculatePeriodDelta(100, 0)).toEqual({ deltaCents: 100, deltaPercent: null });
  });
});

describe("calculateRollingVelocity", () => {
  it("uses a 30-day carry-forward window when both endpoints exist", () => {
    const velocity = calculateRollingVelocity(
      [
        { date: "2024-01-31", totalCents: 130_000 },
        { date: "2024-01-15", totalCents: 115_000 },
        { date: "2024-01-01", totalCents: 100_000 },
      ],
      30,
      "2024-01-31",
    );

    expect(velocity).toEqual({
      averageDailyCents: 1_000,
      monthlyCents: 1_000 * 30.4375,
      elapsedDays: 30,
      netCents: 30_000,
    });
    expect(AVERAGE_DAYS_PER_MONTH).toBe(30.4375);
  });

  it("ignores missing days between the same endpoints", () => {
    const endpointsOnly = calculateRollingVelocity(
      [
        { date: "2024-01-01", totalCents: 100_000 },
        { date: "2024-01-31", totalCents: 130_000 },
      ],
      30,
      "2024-01-31",
    );
    const withMiddle = calculateRollingVelocity(
      [
        { date: "2024-01-01", totalCents: 100_000 },
        { date: "2024-01-10", totalCents: 110_000 },
        { date: "2024-01-31", totalCents: 130_000 },
      ],
      30,
      "2024-01-31",
    );

    expect(endpointsOnly).toEqual(withMiddle);
  });

  it("shrinks the window when the opening balance is missing", () => {
    const velocity = calculateRollingVelocity(
      [
        { date: "2024-01-11", totalCents: 100_000 },
        { date: "2024-01-31", totalCents: 130_000 },
      ],
      30,
      "2024-01-31",
    );

    expect(velocity.elapsedDays).toBe(20);
    expect(velocity.netCents).toBe(30_000);
    expect(velocity.averageDailyCents).toBe(1_500);
    expect(velocity.monthlyCents).toBe(1_500 * 30.4375);
  });

  it("carries the last known balance into the window start", () => {
    const velocity = calculateRollingVelocity(
      [
        { date: "2023-12-15", totalCents: 80_000 },
        { date: "2024-01-31", totalCents: 110_000 },
      ],
      30,
      "2024-01-31",
    );

    expect(velocity).toEqual({
      averageDailyCents: 1_000,
      monthlyCents: 1_000 * 30.4375,
      elapsedDays: 30,
      netCents: 30_000,
    });
  });

  it("returns zero and negative net savings", () => {
    expect(
      calculateRollingVelocity(
        [
          { date: "2024-01-01", totalCents: 100_000 },
          { date: "2024-01-31", totalCents: 100_000 },
        ],
        30,
        "2024-01-31",
      ),
    ).toMatchObject({ averageDailyCents: 0, monthlyCents: 0, netCents: 0, elapsedDays: 30 });

    expect(
      calculateRollingVelocity(
        [
          { date: "2024-01-01", totalCents: 130_000 },
          { date: "2024-01-31", totalCents: 100_000 },
        ],
        30,
        "2024-01-31",
      ),
    ).toMatchObject({
      averageDailyCents: -1_000,
      monthlyCents: -1_000 * 30.4375,
      netCents: -30_000,
    });
  });

  it("returns a zero velocity when there is no span to measure", () => {
    expect(calculateRollingVelocity([], 90, "2024-01-31")).toEqual({
      averageDailyCents: 0,
      monthlyCents: 0,
      elapsedDays: 0,
      netCents: 0,
    });
    expect(
      calculateRollingVelocity([{ date: "2024-01-31", totalCents: 10 }], 30, "2024-01-31"),
    ).toEqual({
      averageDailyCents: 0,
      monthlyCents: 0,
      elapsedDays: 0,
      netCents: 0,
    });
  });

  it("lets the last duplicate win and ignores totals after asOfDate", () => {
    const velocity = calculateRollingVelocity(
      [
        { date: "2024-01-01", totalCents: 1 },
        { date: "2024-01-01", totalCents: 100_000 },
        { date: "2024-01-31", totalCents: 130_000 },
        { date: "2024-02-15", totalCents: 999_999 },
      ],
      30,
      "2024-01-31",
    );
    expect(velocity.netCents).toBe(30_000);
  });

  it("rejects a non-positive window and bad dates", () => {
    expect(() => calculateRollingVelocity([], 0, "2024-01-31")).toThrow(/windowDays/);
    expect(() => calculateRollingVelocity([], 1.5, "2024-01-31")).toThrow(/windowDays/);
    expect(() => calculateRollingVelocity([], 30, "2024-02-30")).toThrow(/Invalid date/);
  });
});

describe("projectCompletionDate", () => {
  it("marks a funded goal complete before looking at velocity", () => {
    expect(projectCompletionDate(10_000, 10_000, -50, "2024-01-01")).toEqual({
      projectedDate: "2024-01-01",
      daysRemaining: 0,
      status: "complete",
    });
    expect(projectCompletionDate(10_001, 10_000, 0, "2024-05-01").status).toBe("complete");
    expect(projectCompletionDate(0, 0, 0, "2024-01-01").status).toBe("complete");
  });

  it("marks a shortfall with non-positive velocity as stalled", () => {
    expect(projectCompletionDate(100, 1_000, 0, "2024-01-01")).toEqual({
      projectedDate: null,
      daysRemaining: null,
      status: "stalled",
    });
    expect(projectCompletionDate(100, 1_000, -5, "2024-01-01").status).toBe("stalled");
    expect(projectCompletionDate(-500, 0, 0, "2024-01-01").status).toBe("stalled");
  });

  it("projects whole days and rounds partial days up", () => {
    expect(projectCompletionDate(0, 1_000, 30, "2024-01-01")).toEqual({
      projectedDate: "2024-02-04",
      daysRemaining: 34,
      status: "on_track",
    });
    expect(projectCompletionDate(0, 100, 30.5, "2024-01-01")).toEqual({
      projectedDate: "2024-01-05",
      daysRemaining: 4,
      status: "on_track",
    });
  });

  it("crosses leap day and the new year", () => {
    expect(projectCompletionDate(0, 200, 100, "2024-02-27").projectedDate).toBe("2024-02-29");
    expect(projectCompletionDate(0, 2, 1, "2024-02-28").projectedDate).toBe("2024-03-01");
    expect(projectCompletionDate(0, 1, 1, "2024-12-31").projectedDate).toBe("2025-01-01");
  });

  it("projects a negative balance back to a zero target", () => {
    expect(projectCompletionDate(-500, 0, 100, "2024-01-01")).toEqual({
      projectedDate: "2024-01-06",
      daysRemaining: 5,
      status: "on_track",
    });
  });

  it("rejects a negative target and a bad as-of date", () => {
    expect(() => projectCompletionDate(0, -1, 1, "2024-01-01")).toThrow(/targetCents/);
    expect(() => projectCompletionDate(0, 1, 1, "2024-02-30")).toThrow(/Invalid date/);
  });
});

describe("detectMissingDeposit", () => {
  const deposit: ExpectedDeposit = {
    accountId: "chk",
    expectedAmountCents: 10_000,
    cadence: "biweekly",
    nextExpectedDate: "2024-06-01",
    graceDays: 2,
  };

  function snapshot(date: string, balanceCents: number, accountId = "chk"): BalanceSnapshot {
    return {
      accountId,
      owner: "partner_a",
      bucket: "checking",
      date,
      balanceCents,
      syncedAt: "2024-06-01T12:00:00.000Z",
    };
  }

  it("does not flag the day before the grace deadline", () => {
    const result = detectMissingDeposit([snapshot("2024-05-31", 50_000)], deposit, "2024-06-02");
    expect(result.graceDeadline).toBe("2024-06-03");
    expect(result.missing).toBe(false);
    expect(result.thresholdCents).toBe(9_500);
  });

  it("flags the deadline when the increase stays under 95%", () => {
    const result = detectMissingDeposit(
      [snapshot("2024-05-31", 50_000), snapshot("2024-06-03", 59_499)],
      deposit,
      "2024-06-03",
    );
    expect(result.observedIncreaseCents).toBe(9_499);
    expect(result.missing).toBe(true);
  });

  it("accepts an increase of exactly 95%", () => {
    const result = detectMissingDeposit(
      [snapshot("2024-05-31", 50_000), snapshot("2024-06-03", 59_500)],
      deposit,
      "2024-06-03",
    );
    expect(result.observedIncreaseCents).toBe(9_500);
    expect(result.missing).toBe(false);
  });

  it("uses the peak in the window when the balance drops afterward", () => {
    const result = detectMissingDeposit(
      [
        snapshot("2024-05-31", 50_000),
        snapshot("2024-06-01", 60_000),
        snapshot("2024-06-02", 52_000),
      ],
      deposit,
      "2024-06-03",
    );
    expect(result.observedIncreaseCents).toBe(10_000);
    expect(result.missing).toBe(false);
  });

  it("ignores a deposit that arrives after the deadline", () => {
    const result = detectMissingDeposit(
      [snapshot("2024-05-31", 50_000), snapshot("2024-06-04", 70_000)],
      deposit,
      "2024-06-04",
    );
    expect(result.observedIncreaseCents).toBe(0);
    expect(result.missing).toBe(true);
  });

  it("ignores other accounts and snapshots after asOfDate", () => {
    const result = detectMissingDeposit(
      [
        snapshot("2024-05-31", 50_000),
        snapshot("2024-06-01", 90_000, "other"),
        snapshot("2024-06-05", 90_000),
      ],
      deposit,
      "2024-06-03",
    );
    expect(result.missing).toBe(true);
    expect(result.observedIncreaseCents).toBe(0);
  });

  it("treats a zero-grace deposit as due on the expected date", () => {
    const dueToday: ExpectedDeposit = { ...deposit, graceDays: 0 };
    expect(detectMissingDeposit([snapshot("2024-05-31", 50_000)], dueToday, "2024-05-31").missing).toBe(false);
    expect(detectMissingDeposit([snapshot("2024-05-31", 50_000)], dueToday, "2024-06-01").missing).toBe(true);
    expect(
      detectMissingDeposit(
        [snapshot("2024-05-31", 50_000), snapshot("2024-06-01", 60_000)],
        dueToday,
        "2024-06-01",
      ).missing,
    ).toBe(false);
  });

  it("flags a closed window when no baseline exists to measure an increase", () => {
    const result = detectMissingDeposit([snapshot("2024-06-01", 60_000)], deposit, "2024-06-03");
    expect(result.observedIncreaseCents).toBeNull();
    expect(result.missing).toBe(true);
  });

  it("rounds the 95% threshold up to the next cent", () => {
    const odd: ExpectedDeposit = { ...deposit, expectedAmountCents: 101 };
    const short = detectMissingDeposit(
      [snapshot("2024-05-31", 0), snapshot("2024-06-01", 95)],
      odd,
      "2024-06-03",
    );
    const enough = detectMissingDeposit(
      [snapshot("2024-05-31", 0), snapshot("2024-06-01", 96)],
      odd,
      "2024-06-03",
    );
    expect(short.thresholdCents).toBe(96);
    expect(short.missing).toBe(true);
    expect(enough.missing).toBe(false);
  });

  it("lets the last snapshot on a date win", () => {
    const result = detectMissingDeposit(
      [snapshot("2024-05-31", 50_000), snapshot("2024-06-01", 50_000), snapshot("2024-06-01", 60_000)],
      deposit,
      "2024-06-03",
    );
    expect(result.observedIncreaseCents).toBe(10_000);
    expect(result.missing).toBe(false);
  });
});
