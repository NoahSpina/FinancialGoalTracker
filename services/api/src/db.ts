import {
  DeleteCommand,
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import {
  AccountMappingSchema,
  BalanceSnapshotSchema,
  DailyBucketPointSchema,
  ExpectedDepositSchema,
  GoalConfigSchema,
  PartitionKey,
  SortPrefix,
  goalConfigKey,
  type AccountMapping,
  type BalanceSnapshot,
  type DailyBucketPoint,
  type ExpectedDeposit,
  type GoalConfig,
} from "@goal-tracker/shared";

export interface RejectedKey {
  PK: string;
  SK: string;
}

export interface QueryLoadResult<T> {
  items: T[];
  rejected: RejectedKey[];
}

function stripKeyAttributes(item: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (key === "PK" || key === "SK" || key === "entityType") {
      continue;
    }
    body[key] = value;
  }
  return body;
}

async function queryPartition<T>(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  pk: string,
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  keyCondition: string,
  expressionValues: Record<string, string>,
): Promise<QueryLoadResult<T>> {
  const items: T[] = [];
  const rejected: RejectedKey[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;

  do {
    const page = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: keyCondition,
        ExpressionAttributeValues: { ":pk": pk, ...expressionValues },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );

    for (const item of page.Items ?? []) {
      const pkVal = String(item.PK ?? "");
      const skVal = String(item.SK ?? "");
      const parsed = schema.safeParse(stripKeyAttributes(item as Record<string, unknown>));
      if (parsed.success && parsed.data !== undefined) {
        items.push(parsed.data);
      } else {
        rejected.push({ PK: pkVal, SK: skVal });
      }
    }

    exclusiveStartKey = page.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey !== undefined);

  return { items, rejected };
}

export async function getGoals(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
): Promise<QueryLoadResult<GoalConfig>> {
  return queryPartition(docClient, tableName, PartitionKey.goalConfig, GoalConfigSchema, "PK = :pk", {});
}

export async function getAccountMappings(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
): Promise<QueryLoadResult<AccountMapping>> {
  return queryPartition(docClient, tableName, PartitionKey.accountConfig, AccountMappingSchema, "PK = :pk", {});
}

export async function getExpectedDeposits(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
): Promise<QueryLoadResult<ExpectedDeposit>> {
  return queryPartition(
    docClient,
    tableName,
    PartitionKey.depositConfig,
    ExpectedDepositSchema,
    "PK = :pk",
    {},
  );
}

export async function getDailySummaries(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  startDate: string,
  endDate: string,
): Promise<QueryLoadResult<DailyBucketPoint>> {
  return queryPartition(
    docClient,
    tableName,
    PartitionKey.dailySummary,
    DailyBucketPointSchema,
    "PK = :pk AND SK BETWEEN :start AND :end",
    {
      ":start": `${SortPrefix.date}${startDate}`,
      ":end": `${SortPrefix.date}${endDate}`,
    },
  );
}

export async function getRecentAccountSnapshots(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  accountId: string,
  startDate: string,
  endDate: string,
): Promise<QueryLoadResult<BalanceSnapshot>> {
  return queryPartition(
    docClient,
    tableName,
    `${SortPrefix.account}${accountId}`,
    BalanceSnapshotSchema,
    "PK = :pk AND SK BETWEEN :start AND :end",
    {
      ":start": `${SortPrefix.date}${startDate}`,
      ":end": `${SortPrefix.date}${endDate}`,
    },
  );
}

export async function putGoal(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  goal: GoalConfig,
): Promise<void> {
  const key = goalConfigKey(goal.goalId);
  const item: Record<string, unknown> = { ...key, ...goal };
  if (goal.notes === undefined) {
    delete item.notes;
  }
  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: item,
    }),
  );
}

export async function deleteGoal(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  goalId: string,
): Promise<void> {
  const key = goalConfigKey(goalId);
  await docClient.send(
    new DeleteCommand({
      TableName: tableName,
      Key: { PK: key.PK, SK: key.SK },
    }),
  );
}