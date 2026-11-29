import { z } from "zod";

import { IsoDateSchema, NullableIsoDateSchema } from "./isoDate";

export const CentsSchema = z.number().int().refine((value) => Number.isSafeInteger(value), {
  message: "Expected a safe integer number of cents",
});

export const BucketEnum = z.enum(["house", "travel", "emergency", "checking", "retirement"]);
export const OwnerEnum = z.enum(["partner_a", "partner_b", "joint"]);
export const DepositCadenceSchema = z.enum(["biweekly", "semimonthly", "monthly"]);
export const ProjectionStatusSchema = z.enum(["complete", "on_track", "stalled"]);

export type Bucket = z.infer<typeof BucketEnum>;
export type Owner = z.infer<typeof OwnerEnum>;
export type DepositCadence = z.infer<typeof DepositCadenceSchema>;
export type ProjectionStatus = z.infer<typeof ProjectionStatusSchema>;

export const AccountMappingSchema = z.object({
  accountId: z.string().min(1),
  owner: OwnerEnum,
  bucket: BucketEnum,
  displayName: z.string().min(1),
  active: z.boolean(),
});

export const BalanceSnapshotSchema = z.object({
  accountId: z.string().min(1),
  owner: OwnerEnum,
  bucket: BucketEnum,
  date: IsoDateSchema,
  balanceCents: CentsSchema,
  availableBalanceCents: CentsSchema.optional(),
  syncedAt: z.string().datetime({ offset: true }),
});

export const ExpectedDepositSchema = z.object({
  accountId: z.string().min(1),
  expectedAmountCents: CentsSchema.refine((value) => value > 0, "Expected a positive amount"),
  cadence: DepositCadenceSchema,
  nextExpectedDate: IsoDateSchema,
  graceDays: z.number().int().nonnegative().default(2),
});

const goalIdSchema = z
  .string()
  .min(1)
  .refine((value) => !value.includes("#"), "goalId must not contain '#'");

export const GoalConfigSchema = z.object({
  goalId: goalIdSchema,
  bucket: BucketEnum,
  name: z.string().min(1),
  targetCents: CentsSchema.refine((value) => value >= 0, "Target must be >= 0"),
  targetDate: IsoDateSchema,
  notes: z.string().optional(),
});

export const PeriodDeltaSchema = z.object({
  deltaCents: CentsSchema.nullable(),
  deltaPercent: z.number().finite().nullable(),
});

export const BucketTotalSchema = z.object({
  bucket: BucketEnum,
  totalCents: CentsSchema,
});

export const Velocity90dSchema = z.object({
  windowDays: z.literal(90),
  elapsedDays: z.number().int().nonnegative(),
  netCents: CentsSchema,
  averageDailyCents: z.number().finite(),
  monthlyCents: z.number().finite(),
});

export const GoalProgressViewSchema = z.object({
  goalId: z.string().min(1),
  name: z.string().min(1),
  bucket: BucketEnum,
  currentCents: CentsSchema,
  targetCents: CentsSchema.refine((value) => value >= 0, "Target must be >= 0"),
  percentComplete: z.number().min(0).max(100),
  remainingCents: z.number().int().nonnegative(),
  isComplete: z.boolean(),
  targetDate: IsoDateSchema,
  projectedCompletionDate: NullableIsoDateSchema,
  daysRemaining: z.number().int().nonnegative().nullable(),
  projectionStatus: ProjectionStatusSchema,
});

export const DigestGoalSchema = GoalProgressViewSchema.extend({
  delta7d: PeriodDeltaSchema,
  delta30d: PeriodDeltaSchema,
  velocity90d: Velocity90dSchema,
});

export const MissingDepositAlertSchema = z.object({
  accountId: z.string().min(1),
  owner: OwnerEnum,
  displayName: z.string().min(1),
  cadence: DepositCadenceSchema,
  expectedAmountCents: CentsSchema.refine((value) => value > 0, "Expected a positive amount"),
  expectedDate: IsoDateSchema,
  graceDays: z.number().int().nonnegative(),
  graceDeadline: IsoDateSchema,
  observedIncreaseCents: CentsSchema.nullable(),
});

/** View model for the weekly React Email digest. */
export const WeeklyDigestDataSchema = z.object({
  asOfDate: IsoDateSchema,
  combinedBucketTotals: z.array(BucketTotalSchema),
  combinedTotalCents: CentsSchema,
  delta7d: PeriodDeltaSchema,
  delta30d: PeriodDeltaSchema,
  velocity90d: Velocity90dSchema,
  goals: z.array(DigestGoalSchema),
  missingDepositAlerts: z.array(MissingDepositAlertSchema),
});

export const DailyBucketPointSchema = z.object({
  date: IsoDateSchema,
  buckets: z.array(BucketTotalSchema),
  combinedTotalCents: CentsSchema,
});

export const SyncStatusSchema = z.object({
  lastSyncedAt: z.string().datetime({ offset: true }).nullable(),
  lastSyncDate: NullableIsoDateSchema,
  ok: z.boolean(),
  accountsSynced: z.number().int().nonnegative(),
  accountsExpected: z.number().int().nonnegative(),
  errors: z.array(z.string()),
});

/** `GET /dashboard` response. */
export const DashboardResponseSchema = z.object({
  asOfDate: IsoDateSchema,
  totals: z.array(BucketTotalSchema),
  combinedTotalCents: CentsSchema,
  delta7d: PeriodDeltaSchema,
  delta30d: PeriodDeltaSchema,
  velocity90d: Velocity90dSchema,
  goals: z.array(DigestGoalSchema),
  missingDepositAlerts: z.array(MissingDepositAlertSchema),
  history: z.array(DailyBucketPointSchema),
  syncStatus: SyncStatusSchema,
});

export type AccountMapping = z.infer<typeof AccountMappingSchema>;
export type BalanceSnapshot = z.infer<typeof BalanceSnapshotSchema>;
export type ExpectedDeposit = z.infer<typeof ExpectedDepositSchema>;
export type GoalConfig = z.infer<typeof GoalConfigSchema>;
export type PeriodDelta = z.infer<typeof PeriodDeltaSchema>;
export type BucketTotal = z.infer<typeof BucketTotalSchema>;
export type GoalProgressView = z.infer<typeof GoalProgressViewSchema>;
export type DigestGoal = z.infer<typeof DigestGoalSchema>;
export type MissingDepositAlert = z.infer<typeof MissingDepositAlertSchema>;
export type WeeklyDigestData = z.infer<typeof WeeklyDigestDataSchema>;
export type DailyBucketPoint = z.infer<typeof DailyBucketPointSchema>;
export type SyncStatus = z.infer<typeof SyncStatusSchema>;
export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;
