import {
  BucketEnum,
  DashboardResponseSchema,
  addIsoDays,
  calculateGoalProgress,
  calculatePeriodDelta,
  calculateRollingVelocity,
  detectMissingDeposit,
  projectCompletionDate,
  toNYDateString,
  type AccountMapping,
  type BalanceSnapshot,
  type Bucket,
  type DailyBucketPoint,
  type DashboardResponse,
  type DigestGoal,
  type ExpectedDeposit,
  type GoalConfig,
  type MissingDepositAlert,
  type SyncStatus,
} from "@goal-tracker/shared";

export interface AssembleDashboardInput {
  summaries: DailyBucketPoint[];
  goals: GoalConfig[];
  deposits: ExpectedDeposit[];
  accountMappings: AccountMapping[];
  snapshotsByAccount: ReadonlyMap<string, readonly BalanceSnapshot[]>;
  now: Date;
  /** Number of days of history to return after metrics are computed. */
  historyDays: number;
}

const ZERO_VELOCITY = {
  windowDays: 90 as const,
  elapsedDays: 0,
  netCents: 0,
  averageDailyCents: 0,
  monthlyCents: 0,
};

export function assembleDashboard(input: AssembleDashboardInput): DashboardResponse {
  const asOfDate = toNYDateString(input.now);
  const sorted = [...input.summaries].sort((left, right) =>
    left.date < right.date ? -1 : left.date > right.date ? 1 : 0,
  );

  const mappingByAccount = new Map(input.accountMappings.map((row) => [row.accountId, row]));
  const activeMappings = input.accountMappings.filter((row) => row.active);
  const depositAccountIds = new Set(input.deposits.map((d) => d.accountId));

  if (sorted.length === 0) {
    return DashboardResponseSchema.parse(buildEmptyState(input.goals, asOfDate, activeMappings.length));
  }

  const current = latestOnOrBefore(sorted, asOfDate);
  if (current === undefined) {
    return DashboardResponseSchema.parse(buildEmptyState(input.goals, asOfDate, activeMappings.length));
  }

  const prior7 = latestOnOrBefore(sorted, addIsoDays(asOfDate, -7));
  const prior30 = latestOnOrBefore(sorted, addIsoDays(asOfDate, -30));

  const delta7d = calculatePeriodDelta(
    current.combinedTotalCents,
    priorCombined(prior7, current),
  );
  const delta30d = calculatePeriodDelta(
    current.combinedTotalCents,
    priorCombined(prior30, current),
  );

  const householdSeries = seriesUpTo(sorted, asOfDate, (point) => point.combinedTotalCents);
  const householdVelocity = calculateRollingVelocity(householdSeries, 90, asOfDate);

  const digestGoals: DigestGoal[] = input.goals.map((goal) =>
    buildDigestGoal(goal, sorted, asOfDate, current),
  );

  const combinedBucketTotals = BucketEnum.options.map((bucket) => ({
    bucket,
    totalCents: bucketTotalCents(current, bucket),
  }));

  const missingDepositAlerts: MissingDepositAlert[] = [];
  for (const deposit of input.deposits) {
    const mapping = mappingByAccount.get(deposit.accountId);
    if (mapping === undefined) {
      continue;
    }
    const snapshots = input.snapshotsByAccount.get(deposit.accountId) ?? [];
    const detection = detectMissingDeposit(snapshots, deposit, asOfDate);
    if (!detection.missing) {
      continue;
    }
    missingDepositAlerts.push({
      accountId: deposit.accountId,
      owner: mapping.owner,
      displayName: mapping.displayName,
      cadence: deposit.cadence,
      expectedAmountCents: deposit.expectedAmountCents,
      expectedDate: detection.expectedDate,
      graceDays: deposit.graceDays,
      graceDeadline: detection.graceDeadline,
      observedIncreaseCents: detection.observedIncreaseCents,
    });
  }

  const lastSyncDate = current.date;
  const syncStatus = deriveSyncStatus({
    asOfDate,
    lastSyncDate,
    activeMappings,
    depositAccountIds,
    snapshotsByAccount: input.snapshotsByAccount,
    hasSummaryForAsOf: current.date === asOfDate,
  });

  const historyStart = addIsoDays(asOfDate, -(input.historyDays - 1));
  const history = sorted.filter((point) => point.date >= historyStart && point.date <= asOfDate);

  const data = {
    asOfDate,
    totals: combinedBucketTotals,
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
    missingDepositAlerts,
    history,
    syncStatus,
  };

  return DashboardResponseSchema.parse(data);
}

function buildEmptyState(goals: GoalConfig[], asOfDate: string, accountsExpected: number): DashboardResponse {
  const totals = BucketEnum.options.map((bucket) => ({
    bucket,
    totalCents: 0,
  }));

  const nullDelta = { deltaCents: null, deltaPercent: null };
  const emptyGoals: DigestGoal[] = goals.map((goal) => {
    const progress = calculateGoalProgress(0, goal.targetCents);
    const projection = projectCompletionDate(0, goal.targetCents, 0, asOfDate);
    return {
      goalId: goal.goalId,
      name: goal.name,
      bucket: goal.bucket,
      currentCents: 0,
      targetCents: goal.targetCents,
      percentComplete: progress.percentComplete,
      remainingCents: progress.remainingCents,
      isComplete: progress.isComplete,
      targetDate: goal.targetDate,
      projectedCompletionDate: projection.projectedDate,
      daysRemaining: projection.daysRemaining,
      projectionStatus: projection.status,
      delta7d: nullDelta,
      delta30d: nullDelta,
      velocity90d: ZERO_VELOCITY,
    };
  });

  const syncStatus: SyncStatus = {
    lastSyncedAt: null,
    lastSyncDate: null,
    ok: false,
    accountsSynced: 0,
    accountsExpected,
    errors: [],
  };

  return {
    asOfDate,
    totals,
    combinedTotalCents: 0,
    delta7d: nullDelta,
    delta30d: nullDelta,
    velocity90d: ZERO_VELOCITY,
    goals: emptyGoals,
    missingDepositAlerts: [],
    history: [],
    syncStatus,
  };
}

interface DeriveSyncStatusInput {
  asOfDate: string;
  lastSyncDate: string;
  activeMappings: AccountMapping[];
  depositAccountIds: Set<string>;
  snapshotsByAccount: ReadonlyMap<string, readonly BalanceSnapshot[]>;
  hasSummaryForAsOf: boolean;
}

function deriveSyncStatus(input: DeriveSyncStatusInput): SyncStatus {
  let lastSyncedAt: string | null = null;
  for (const accountId of input.depositAccountIds) {
    const snapshots = input.snapshotsByAccount.get(accountId) ?? [];
    for (const snapshot of snapshots) {
      if (snapshot.syncedAt > (lastSyncedAt ?? "")) {
        lastSyncedAt = snapshot.syncedAt;
      }
    }
  }

  let accountsSynced = 0;
  for (const accountId of input.depositAccountIds) {
    const mapping = input.activeMappings.find((m) => m.accountId === accountId);
    if (mapping === undefined || !mapping.active) {
      continue;
    }
    const snapshots = input.snapshotsByAccount.get(accountId) ?? [];
    if (snapshots.some((s) => s.date === input.lastSyncDate)) {
      accountsSynced += 1;
    }
  }

  return {
    lastSyncedAt,
    lastSyncDate: input.lastSyncDate,
    ok: input.hasSummaryForAsOf,
    accountsSynced,
    accountsExpected: input.activeMappings.length,
    errors: [],
  };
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

  const delta7d = calculatePeriodDelta(
    currentCents,
    priorBucketCents(prior7, goal.bucket, current),
  );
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

function priorCombined(
  prior: DailyBucketPoint | undefined,
  current: DailyBucketPoint,
): number | null {
  if (prior === undefined || prior.date === current.date) {
    return null;
  }
  return prior.combinedTotalCents;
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

function bucketTotalCents(point: DailyBucketPoint, bucket: Bucket): number {
  const row = point.buckets.find((entry) => entry.bucket === bucket);
  return row?.totalCents ?? 0;
}

function seriesUpTo(
  sorted: DailyBucketPoint[],
  asOfDate: string,
  pick: (point: DailyBucketPoint) => number,
): Array<{ date: string; totalCents: number }> {
  return sorted
    .filter((point) => point.date <= asOfDate)
    .map((point) => ({ date: point.date, totalCents: pick(point) }));
}