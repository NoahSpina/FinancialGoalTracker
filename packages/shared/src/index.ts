export { MoneyParseError, formatCents, parseDollarsToCents } from "./utils/money";
export { addIsoDays, diffIsoDays, isValidIsoDate, toNYDateString } from "./utils/date";

export { IsoDateSchema, NullableIsoDateSchema } from "./schemas/isoDate";
export type { IsoDate } from "./schemas/isoDate";

export {
  SimpleFinAccountSchema,
  SimpleFinAccountsResponseSchema,
  SimpleFinConnectionSchema,
  SimpleFinErrorSchema,
  SimpleFinOrgSchema,
  SimpleFinTransactionSchema,
} from "./schemas/simplefin";
export type {
  SimpleFinAccount,
  SimpleFinAccountsResponse,
  SimpleFinConnection,
  SimpleFinError,
  SimpleFinOrg,
  SimpleFinTransaction,
} from "./schemas/simplefin";

export {
  AccountMappingSchema,
  BalanceSnapshotSchema,
  BucketEnum,
  BucketTotalSchema,
  CentsSchema,
  DailyBucketPointSchema,
  DashboardResponseSchema,
  DepositCadenceSchema,
  DigestGoalSchema,
  ExpectedDepositSchema,
  GoalConfigSchema,
  GoalProgressViewSchema,
  MissingDepositAlertSchema,
  OwnerEnum,
  PeriodDeltaSchema,
  ProjectionStatusSchema,
  SyncStatusSchema,
  Velocity90dSchema,
  WeeklyDigestDataSchema,
} from "./schemas/domain";
export type {
  AccountMapping,
  BalanceSnapshot,
  Bucket,
  BucketTotal,
  DailyBucketPoint,
  DashboardResponse,
  DepositCadence,
  DigestGoal,
  ExpectedDeposit,
  GoalConfig,
  GoalProgressView,
  MissingDepositAlert,
  Owner,
  PeriodDelta,
  ProjectionStatus,
  SyncStatus,
  WeeklyDigestData,
} from "./schemas/domain";

export {
  EntityType,
  PartitionKey,
  SortPrefix,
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
} from "./db/keys";
export type { DynamoKey, KeyRef } from "./db/keys";

export {
  AVERAGE_DAYS_PER_MONTH,
  calculateGoalProgress,
  calculatePeriodDelta,
  calculateRollingVelocity,
  detectMissingDeposit,
  projectCompletionDate,
} from "./math/projections";
export type {
  CompletionProjection,
  GoalProgress,
  MissingDepositResult,
  RollingVelocity,
} from "./math/projections";
