import {
  BucketEnum,
  DashboardResponseSchema,
  GoalConfigSchema,
  addIsoDays,
  calculateGoalProgress,
  calculatePeriodDelta,
  calculateRollingVelocity,
  projectCompletionDate,
  toNYDateString,
  type Bucket,
  type DailyBucketPoint,
  type DashboardResponse,
  type DigestGoal,
  type GoalConfig,
  type MissingDepositAlert,
} from "@goal-tracker/shared";

const HISTORY_DAYS = 95;

let goals: GoalConfig[] = [
  {
    goalId: "house-down-payment",
    bucket: "house",
    name: "House Down Payment",
    targetCents: 120_000_00,
    targetDate: "2027-06-01",
    notes: "20% down on target purchase",
  },
  {
    goalId: "italy-trip",
    bucket: "travel",
    name: "Italy Trip",
    targetCents: 12_000_00,
    targetDate: "2026-09-15",
  },
];

let showMissingDepositAlert = true;

function baseBucketsForDay(dayIndex: number): Record<Bucket, number> {
  const house = 42_000_00 + dayIndex * 18_500;
  const travel = 3_200_00 + dayIndex * 2_100;
  return {
    house,
    travel,
    emergency: 18_500_00,
    checking: 6_200_00 + dayIndex * 50,
    retirement: 285_000_00 + dayIndex * 1_200,
  };
}

function buildHistory(endDate: string): DailyBucketPoint[] {
  const start = addIsoDays(endDate, -(HISTORY_DAYS - 1));
  const points: DailyBucketPoint[] = [];
  for (let d = 0; d < HISTORY_DAYS; d++) {
    const date = addIsoDays(start, d);
    const cents = baseBucketsForDay(d);
    const buckets = BucketEnum.options.map((bucket) => ({
      bucket,
      totalCents: cents[bucket],
    }));
    const combinedTotalCents = buckets.reduce((sum, row) => sum + row.totalCents, 0);
    points.push({ date, buckets, combinedTotalCents });
  }
  return points;
}

function bucketTotalCents(point: DailyBucketPoint, bucket: Bucket): number {
  const row = point.buckets.find((b) => b.bucket === bucket);
  return row?.totalCents ?? 0;
}

function latestOnOrBefore(
  sorted: DailyBucketPoint[],
  maxDate: string,
): DailyBucketPoint | undefined {
  let found: DailyBucketPoint | undefined;
  for (const point of sorted) {
    if (point.date <= maxDate) {
      found = point;
    }
  }
  return found;
}

function priorBucketCents(
  prior: DailyBucketPoint | undefined,
  bucket: Bucket,
  current: DailyBucketPoint,
): number | null {
  if (prior === undefined || prior.date === current.date) {
    return null;
  }
  return bucketTotalCents(prior, bucket);
}

function priorCombined(
  prior: DailyBucketPoint | undefined,
  current: DailyBucketPoint,
): number | null {
  if (prior === undefined || prior.date === current.date) {
    return null;
  }
  return prior.combinedTotalCents;
}

function seriesUpTo(
  sorted: DailyBucketPoint[],
  asOfDate: string,
  pick: (point: DailyBucketPoint) => number,
): { date: string; totalCents: number }[] {
  return sorted
    .filter((point) => point.date <= asOfDate)
    .map((point) => ({ date: point.date, totalCents: pick(point) }));
}

function buildDigestGoal(
  goal: GoalConfig,
  sorted: DailyBucketPoint[],
  asOfDate: string,
  current: DailyBucketPoint,
): DigestGoal {
  const currentCents = bucketTotalCents(current, goal.bucket);
  const progress = calculateGoalProgress(currentCents, goal.targetCents);
  const prior7 = latestOnOrBefore(sorted, addIsoDays(asOfDate, -7));
  const prior30 = latestOnOrBefore(sorted, addIsoDays(asOfDate, -30));
  const delta7d = calculatePeriodDelta(currentCents, priorBucketCents(prior7, goal.bucket, current));
  const delta30d = calculatePeriodDelta(
    currentCents,
    priorBucketCents(prior30, goal.bucket, current),
  );
  const bucketSeries = seriesUpTo(sorted, asOfDate, (point) => bucketTotalCents(point, goal.bucket));
  const velocity = calculateRollingVelocity(bucketSeries, 90, asOfDate);
  const projection = projectCompletionDate(
    currentCents,
    goal.targetCents,
    velocity.averageDailyCents,
    asOfDate,
  );
  return {
    goalId: goal.goalId,
    name: goal.name,
    bucket: goal.bucket,
    currentCents,
    targetCents: goal.targetCents,
    percentComplete: progress.percentComplete,
    remainingCents: progress.remainingCents,
    isComplete: progress.isComplete,
    targetDate: goal.targetDate,
    projectedCompletionDate: projection.projectedDate,
    daysRemaining: projection.daysRemaining,
    projectionStatus: projection.status,
    delta7d,
    delta30d,
    velocity90d: {
      windowDays: 90,
      elapsedDays: velocity.elapsedDays,
      netCents: velocity.netCents,
      averageDailyCents: velocity.averageDailyCents,
      monthlyCents: velocity.monthlyCents,
    },
  };
}

function missingDepositAlerts(asOfDate: string): MissingDepositAlert[] {
  if (!showMissingDepositAlert) {
    return [];
  }
  const expectedDate = addIsoDays(asOfDate, -5);
  return [
    {
      accountId: "mock-joint-checking",
      owner: "joint",
      displayName: "Joint Checking",
      cadence: "biweekly",
      expectedAmountCents: 3_500_00,
      expectedDate,
      graceDays: 2,
      graceDeadline: addIsoDays(expectedDate, 2),
      observedIncreaseCents: 0,
    },
  ];
}

export function toggleMockMissingDepositAlert(enabled: boolean): void {
  showMissingDepositAlert = enabled;
}

export function isMockMissingDepositAlertEnabled(): boolean {
  return showMissingDepositAlert;
}

export function mockFetchDashboard(days: number): DashboardResponse {
  const asOfDate = toNYDateString(new Date());
  const fullHistory = buildHistory(asOfDate);
  const current = latestOnOrBefore(fullHistory, asOfDate) ?? fullHistory[fullHistory.length - 1];
  if (current === undefined) {
    throw new Error("Mock history missing");
  }

  const prior7 = latestOnOrBefore(fullHistory, addIsoDays(asOfDate, -7));
  const prior30 = latestOnOrBefore(fullHistory, addIsoDays(asOfDate, -30));
  const delta7d = calculatePeriodDelta(current.combinedTotalCents, priorCombined(prior7, current));
  const delta30d = calculatePeriodDelta(current.combinedTotalCents, priorCombined(prior30, current));
  const householdSeries = seriesUpTo(fullHistory, asOfDate, (p) => p.combinedTotalCents);
  const householdVelocity = calculateRollingVelocity(householdSeries, 90, asOfDate);

  const digestGoals = goals.map((g) => buildDigestGoal(g, fullHistory, asOfDate, current));
  const totals = BucketEnum.options.map((bucket) => ({
    bucket,
    totalCents: bucketTotalCents(current, bucket),
  }));

  const historyStart = addIsoDays(asOfDate, -(days - 1));
  const history = fullHistory.filter((p) => p.date >= historyStart && p.date <= asOfDate);

  const data = {
    asOfDate,
    totals,
    combinedTotalCents: current.combinedTotalCents,
    delta7d,
    delta30d,
    velocity90d: {
      windowDays: 90 as const,
      elapsedDays: householdVelocity.elapsedDays,
      netCents: householdVelocity.netCents,
      averageDailyCents: householdVelocity.averageDailyCents,
      monthlyCents: householdVelocity.monthlyCents,
    },
    goals: digestGoals,
    missingDepositAlerts: missingDepositAlerts(asOfDate),
    history,
    syncStatus: {
      lastSyncedAt: new Date().toISOString(),
      lastSyncDate: current.date,
      ok: true,
      accountsSynced: 4,
      accountsExpected: 4,
      errors: [] as string[],
    },
  };

  return DashboardResponseSchema.parse(data);
}

export function mockUpsertGoal(goal: GoalConfig): GoalConfig {
  const validated = GoalConfigSchema.parse(goal);
  const idx = goals.findIndex((g) => g.goalId === validated.goalId);
  if (idx >= 0) {
    goals[idx] = validated;
  } else {
    goals.push(validated);
  }
  return validated;
}

export function mockDeleteGoal(goalId: string): void {
  goals = goals.filter((g) => g.goalId !== goalId);
}

/** Test hook to reset in-memory mock state. */
export function resetMockStore(): void {
  goals = [
    {
      goalId: "house-down-payment",
      bucket: "house",
      name: "House Down Payment",
      targetCents: 120_000_00,
      targetDate: "2027-06-01",
      notes: "20% down on target purchase",
    },
    {
      goalId: "italy-trip",
      bucket: "travel",
      name: "Italy Trip",
      targetCents: 12_000_00,
      targetDate: "2026-09-15",
    },
  ];
  showMissingDepositAlert = true;
}