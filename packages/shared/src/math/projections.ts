import type { BalanceSnapshot, ExpectedDeposit, PeriodDelta, ProjectionStatus } from "../schemas/domain";
import { addIsoDays, diffIsoDays, isValidIsoDate } from "../utils/date";

/** Average Gregorian month length: 365.25 / 12. */
export const AVERAGE_DAYS_PER_MONTH = 30.4375;

export interface GoalProgress {
  /** Clamped to 0–100 and rounded to one decimal place. */
  percentComplete: number;
  /** `max(0, targetCents - currentCents)`. */
  remainingCents: number;
  isComplete: boolean;
}

export interface RollingVelocity {
  averageDailyCents: number;
  /** `averageDailyCents * 30.4375`. */
  monthlyCents: number;
  elapsedDays: number;
  netCents: number;
}

export interface CompletionProjection {
  projectedDate: string | null;
  daysRemaining: number | null;
  status: ProjectionStatus;
}

export interface MissingDepositResult {
  missing: boolean;
  expectedDate: string;
  graceDeadline: string;
  /** Null when no snapshot exists strictly before the expected date. */
  observedIncreaseCents: number | null;
  /** Smallest integer cents that is at least 95% of the expected amount. */
  thresholdCents: number;
}

const ZERO_VELOCITY: RollingVelocity = {
  averageDailyCents: 0,
  monthlyCents: 0,
  elapsedDays: 0,
  netCents: 0,
};

export function calculateGoalProgress(currentCents: number, targetCents: number): GoalProgress {
  assertCents("currentCents", currentCents);
  assertCents("targetCents", targetCents);
  if (targetCents < 0) {
    throw new Error("targetCents must be >= 0");
  }

  const remainingCents = Math.max(0, targetCents - currentCents);
  const isComplete = currentCents >= targetCents;
  if (targetCents === 0) {
    return { percentComplete: isComplete ? 100 : 0, remainingCents, isComplete };
  }

  const rawPercent = (currentCents / targetCents) * 100;
  const clamped = Math.min(100, Math.max(0, rawPercent));
  const percentComplete = Math.round(clamped * 10) / 10;
  return { percentComplete, remainingCents, isComplete };
}

/**
 * `deltaPercent` is null when `priorCents` is null or 0.
 * `deltaCents` is null only when `priorCents` is null.
 */
export function calculatePeriodDelta(currentCents: number, priorCents: number | null): PeriodDelta {
  assertCents("currentCents", currentCents);
  if (priorCents === null) {
    return { deltaCents: null, deltaPercent: null };
  }
  assertCents("priorCents", priorCents);
  const deltaCents = currentCents - priorCents;
  if (priorCents === 0) {
    return { deltaCents, deltaPercent: null };
  }
  return { deltaCents, deltaPercent: (deltaCents / priorCents) * 100 };
}

/**
 * Net savings velocity over `windowDays` calendar days ending on `asOfDate`.
 *
 * Totals are stocks. A missing day keeps the previous total and does not reset
 * it to zero. The opening total is the latest observation on or before
 * `asOfDate - windowDays`. If none exists, the earliest observation inside the
 * window is the opening and the denominator shrinks to the covered days.
 * Duplicate dates: the last entry in the array wins. Entries after `asOfDate`
 * are ignored.
 */
export function calculateRollingVelocity(
  dailyTotals: ReadonlyArray<{ date: string; totalCents: number }>,
  windowDays: number,
  asOfDate: string,
): RollingVelocity {
  if (!Number.isSafeInteger(windowDays) || windowDays <= 0) {
    throw new Error(`windowDays must be a positive integer: ${String(windowDays)}`);
  }
  assertIsoDate(asOfDate);

  const byDate = new Map<string, number>();
  for (const point of dailyTotals) {
    assertIsoDate(point.date);
    assertCents(`totalCents on ${point.date}`, point.totalCents);
    if (point.date <= asOfDate) {
      byDate.set(point.date, point.totalCents);
    }
  }

  const dates = [...byDate.keys()].sort();
  const closingDate = dates[dates.length - 1];
  if (closingDate === undefined) {
    return ZERO_VELOCITY;
  }
  const closingCents = requiredTotal(byDate, closingDate);
  const windowStart = addIsoDays(asOfDate, -windowDays);

  let openingDate: string | undefined;
  for (const date of dates) {
    if (date <= windowStart) {
      openingDate = date;
    }
  }

  if (openingDate !== undefined) {
    return velocity(closingCents - requiredTotal(byDate, openingDate), windowDays);
  }

  const firstInWindow = dates.find((date) => date > windowStart);
  if (firstInWindow === undefined) {
    return ZERO_VELOCITY;
  }
  const elapsedDays = diffIsoDays(firstInWindow, asOfDate);
  if (elapsedDays <= 0) {
    return ZERO_VELOCITY;
  }
  return velocity(closingCents - requiredTotal(byDate, firstInWindow), elapsedDays);
}

/**
 * Project the date `currentCents` reaches `targetCents` at a constant daily velocity.
 * Already-funded goals are `complete` even when velocity is not positive.
 * Velocity `<= 0` while still short of the target is `stalled`.
 */
export function projectCompletionDate(
  currentCents: number,
  targetCents: number,
  dailyVelocityCents: number,
  asOfDate: string,
): CompletionProjection {
  assertCents("currentCents", currentCents);
  assertCents("targetCents", targetCents);
  if (targetCents < 0) {
    throw new Error("targetCents must be >= 0");
  }
  if (!Number.isFinite(dailyVelocityCents)) {
    throw new Error("dailyVelocityCents must be finite");
  }
  assertIsoDate(asOfDate);

  if (currentCents >= targetCents) {
    return { projectedDate: asOfDate, daysRemaining: 0, status: "complete" };
  }
  if (dailyVelocityCents <= 0) {
    return { projectedDate: null, daysRemaining: null, status: "stalled" };
  }

  const remaining = targetCents - currentCents;
  if (!Number.isSafeInteger(remaining)) {
    throw new Error("Remaining cents is not a safe integer");
  }
  const daysRemaining = Math.ceil(remaining / dailyVelocityCents);
  if (!Number.isSafeInteger(daysRemaining)) {
    throw new Error("Projected days remaining is not a safe integer");
  }
  return {
    projectedDate: addIsoDays(asOfDate, daysRemaining),
    daysRemaining,
    status: "on_track",
  };
}

/**
 * Flag a deposit whose grace window has closed without a balance increase of at
 * least 95% of `expectedAmountCents`.
 *
 * The window is `nextExpectedDate` through `nextExpectedDate + graceDays`, inclusive.
 * It has passed when `asOfDate` is on or after the deadline. The increase is the
 * peak balance inside the window minus the latest snapshot strictly before the
 * expected date, so a deposit that lands and is partly spent still counts.
 * Snapshots after `asOfDate`, and snapshots for other accounts, are ignored.
 */
export function detectMissingDeposit(
  recentSnapshots: readonly BalanceSnapshot[],
  deposit: ExpectedDeposit,
  asOfDate: string,
): MissingDepositResult {
  assertIsoDate(asOfDate);
  assertIsoDate(deposit.nextExpectedDate);
  assertCents("expectedAmountCents", deposit.expectedAmountCents);
  if (deposit.expectedAmountCents <= 0) {
    throw new Error("expectedAmountCents must be positive");
  }
  if (!Number.isSafeInteger(deposit.graceDays) || deposit.graceDays < 0) {
    throw new Error("graceDays must be a non-negative integer");
  }

  const expectedDate = deposit.nextExpectedDate;
  const graceDeadline = addIsoDays(expectedDate, deposit.graceDays);
  const thresholdCents = depositThresholdCents(deposit.expectedAmountCents);
  const snapshots = snapshotsForAccount(recentSnapshots, deposit.accountId, asOfDate);

  let baseline: BalanceSnapshot | undefined;
  for (const snapshot of snapshots) {
    if (snapshot.date < expectedDate) {
      baseline = snapshot;
    }
  }
  const inWindow = snapshots.filter((snapshot) => snapshot.date >= expectedDate && snapshot.date <= graceDeadline);

  let observedIncreaseCents: number | null;
  if (baseline === undefined) {
    observedIncreaseCents = null;
  } else if (inWindow.length === 0) {
    observedIncreaseCents = 0;
  } else {
    let peak = inWindow[0]?.balanceCents;
    if (peak === undefined) {
      observedIncreaseCents = 0;
    } else {
      for (const snapshot of inWindow) {
        if (snapshot.balanceCents > peak) {
          peak = snapshot.balanceCents;
        }
      }
      observedIncreaseCents = peak - baseline.balanceCents;
    }
  }

  const windowPassed = diffIsoDays(graceDeadline, asOfDate) >= 0;
  const increaseObserved =
    observedIncreaseCents !== null && increaseMeetsThreshold(observedIncreaseCents, deposit.expectedAmountCents);

  return {
    missing: windowPassed && !increaseObserved,
    expectedDate,
    graceDeadline,
    observedIncreaseCents,
    thresholdCents,
  };
}

function velocity(netCents: number, elapsedDays: number): RollingVelocity {
  const averageDailyCents = netCents / elapsedDays;
  return {
    averageDailyCents,
    monthlyCents: averageDailyCents * AVERAGE_DAYS_PER_MONTH,
    elapsedDays,
    netCents,
  };
}

function requiredTotal(byDate: ReadonlyMap<string, number>, date: string): number {
  const total = byDate.get(date);
  if (total === undefined) {
    throw new Error(`Missing total for ${date}`);
  }
  return total;
}

function snapshotsForAccount(
  snapshots: readonly BalanceSnapshot[],
  accountId: string,
  asOfDate: string,
): BalanceSnapshot[] {
  const byDate = new Map<string, BalanceSnapshot>();
  for (const snapshot of snapshots) {
    if (snapshot.accountId !== accountId || snapshot.date > asOfDate) {
      continue;
    }
    assertIsoDate(snapshot.date);
    assertCents(`balanceCents on ${snapshot.date}`, snapshot.balanceCents);
    byDate.set(snapshot.date, snapshot);
  }
  return [...byDate.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([, snapshot]) => snapshot);
}

function depositThresholdCents(expectedAmountCents: number): number {
  const numerator = BigInt(expectedAmountCents) * 19n;
  return Number((numerator + 19n) / 20n);
}

function increaseMeetsThreshold(observedIncreaseCents: number, expectedAmountCents: number): boolean {
  return BigInt(observedIncreaseCents) * 20n >= BigInt(expectedAmountCents) * 19n;
}

function assertCents(label: string, value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer number of cents`);
  }
}

function assertIsoDate(value: string): void {
  if (!isValidIsoDate(value)) {
    throw new Error(`Invalid date: ${value}`);
  }
}
