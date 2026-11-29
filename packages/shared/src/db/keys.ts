import { isValidIsoDate } from "../utils/date";

/**
 * Single-table keys. Ids are non-empty and cannot contain `#`, so each key round-trips.
 *
 * - Account mapping:  PK CONFIG#ACCOUNTS, SK ACCOUNT#<accountId>
 * - Goal config:      PK CONFIG#GOALS,    SK GOAL#<goalId>
 * - Expected deposit: PK CONFIG#DEPOSITS, SK DEPOSIT#<accountId>
 * - Balance snapshot: PK ACCOUNT#<accountId>, SK DATE#<YYYY-MM-DD>
 * - Daily summary:    PK SUMMARY#DAILY, SK DATE#<YYYY-MM-DD>
 */
export const EntityType = {
  AccountMapping: "ACCOUNT_MAPPING",
  GoalConfig: "GOAL_CONFIG",
  ExpectedDeposit: "EXPECTED_DEPOSIT",
  BalanceSnapshot: "BALANCE_SNAPSHOT",
  DailyBucketSummary: "DAILY_BUCKET_SUMMARY",
} as const;

export type EntityType = (typeof EntityType)[keyof typeof EntityType];

export const PartitionKey = {
  accountConfig: "CONFIG#ACCOUNTS",
  goalConfig: "CONFIG#GOALS",
  depositConfig: "CONFIG#DEPOSITS",
  dailySummary: "SUMMARY#DAILY",
} as const;

export const SortPrefix = {
  account: "ACCOUNT#",
  goal: "GOAL#",
  deposit: "DEPOSIT#",
  date: "DATE#",
} as const;

export interface DynamoKey {
  PK: string;
  SK: string;
  entityType: EntityType;
}

export interface KeyRef {
  PK: string;
  SK: string;
}

export function accountMappingKey(accountId: string): DynamoKey {
  return {
    PK: PartitionKey.accountConfig,
    SK: `${SortPrefix.account}${assertId("accountId", accountId)}`,
    entityType: EntityType.AccountMapping,
  };
}

export function goalConfigKey(goalId: string): DynamoKey {
  return {
    PK: PartitionKey.goalConfig,
    SK: `${SortPrefix.goal}${assertId("goalId", goalId)}`,
    entityType: EntityType.GoalConfig,
  };
}

export function expectedDepositKey(accountId: string): DynamoKey {
  return {
    PK: PartitionKey.depositConfig,
    SK: `${SortPrefix.deposit}${assertId("accountId", accountId)}`,
    entityType: EntityType.ExpectedDeposit,
  };
}

export function balanceSnapshotKey(accountId: string, date: string): DynamoKey {
  return {
    PK: `${SortPrefix.account}${assertId("accountId", accountId)}`,
    SK: `${SortPrefix.date}${assertIsoDate(date)}`,
    entityType: EntityType.BalanceSnapshot,
  };
}

export function dailySummaryKey(date: string): DynamoKey {
  return {
    PK: PartitionKey.dailySummary,
    SK: `${SortPrefix.date}${assertIsoDate(date)}`,
    entityType: EntityType.DailyBucketSummary,
  };
}

export function parseAccountMappingKey(key: KeyRef): { accountId: string } {
  assertExactPk(key.PK, PartitionKey.accountConfig);
  return { accountId: stripId(key.SK, SortPrefix.account, "account mapping SK") };
}

export function parseGoalConfigKey(key: KeyRef): { goalId: string } {
  assertExactPk(key.PK, PartitionKey.goalConfig);
  return { goalId: stripId(key.SK, SortPrefix.goal, "goal SK") };
}

export function parseExpectedDepositKey(key: KeyRef): { accountId: string } {
  assertExactPk(key.PK, PartitionKey.depositConfig);
  return { accountId: stripId(key.SK, SortPrefix.deposit, "deposit SK") };
}

export function parseBalanceSnapshotKey(key: KeyRef): { accountId: string; date: string } {
  if (!key.PK.startsWith(SortPrefix.account)) {
    throw new Error(`Invalid balance snapshot PK: ${key.PK}`);
  }
  const accountId = stripId(key.PK, SortPrefix.account, "balance snapshot PK");
  const date = stripDate(key.SK, "balance snapshot SK");
  return { accountId, date };
}

export function parseDailySummaryKey(key: KeyRef): { date: string } {
  assertExactPk(key.PK, PartitionKey.dailySummary);
  return { date: stripDate(key.SK, "daily summary SK") };
}

export function entityTypeFromKey(key: KeyRef): EntityType {
  if (key.PK === PartitionKey.accountConfig) {
    parseAccountMappingKey(key);
    return EntityType.AccountMapping;
  }
  if (key.PK === PartitionKey.goalConfig) {
    parseGoalConfigKey(key);
    return EntityType.GoalConfig;
  }
  if (key.PK === PartitionKey.depositConfig) {
    parseExpectedDepositKey(key);
    return EntityType.ExpectedDeposit;
  }
  if (key.PK === PartitionKey.dailySummary) {
    parseDailySummaryKey(key);
    return EntityType.DailyBucketSummary;
  }
  if (key.PK.startsWith(SortPrefix.account)) {
    parseBalanceSnapshotKey(key);
    return EntityType.BalanceSnapshot;
  }
  throw new Error(`Unrecognized DynamoDB key PK=${key.PK} SK=${key.SK}`);
}

function assertId(label: string, id: string): string {
  if (id.length === 0 || id.includes("#")) {
    throw new Error(`${label} must be a non-empty string without '#': ${JSON.stringify(id)}`);
  }
  return id;
}

function assertIsoDate(date: string): string {
  if (!isValidIsoDate(date)) {
    throw new Error(`Invalid date: ${date}`);
  }
  return date;
}

function assertExactPk(actual: string, expected: string): void {
  if (actual !== expected) {
    throw new Error(`Expected PK ${expected} but received ${actual}`);
  }
}

function stripId(value: string, prefix: string, label: string): string {
  if (!value.startsWith(prefix)) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return assertId(label, value.slice(prefix.length));
}

function stripDate(value: string, label: string): string {
  if (!value.startsWith(SortPrefix.date)) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return assertIsoDate(value.slice(SortPrefix.date.length));
}
