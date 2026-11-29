import {
  BatchWriteCommand,
  PutCommand,
  QueryCommand,
  type BatchWriteCommandInput,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import {
  AccountMappingSchema,
  BalanceSnapshotSchema,
  BucketEnum,
  DailyBucketPointSchema,
  PartitionKey,
  balanceSnapshotKey,
  dailySummaryKey,
  type AccountMapping,
  type BalanceSnapshot,
  type Bucket,
  type BucketTotal,
} from "@goal-tracker/shared";

const BATCH_SIZE = 25;

export interface AccountMappingsLoad {
  active: Map<string, AccountMapping>;
  inactiveIds: Set<string>;
}

export interface DailyBucketSummary {
  date: string;
  buckets: BucketTotal[];
  combinedTotalCents: number;
}

export async function getAccountMappings(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
): Promise<AccountMappingsLoad> {
  const active = new Map<string, AccountMapping>();
  const inactiveIds = new Set<string>();
  let exclusiveStartKey: Record<string, unknown> | undefined;

  do {
    const page = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": PartitionKey.accountConfig },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );

    for (const item of page.Items ?? []) {
      const body: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(item)) {
        if (key === "PK" || key === "SK" || key === "entityType") {
          continue;
        }
        body[key] = value;
      }

      const parsed = AccountMappingSchema.safeParse(body);
      if (!parsed.success) {
        continue;
      }
      if (parsed.data.active) {
        active.set(parsed.data.accountId, parsed.data);
      } else {
        inactiveIds.add(parsed.data.accountId);
      }
    }

    exclusiveStartKey = page.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey !== undefined);

  return { active, inactiveIds };
}

export async function putBalanceSnapshots(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  snapshots: readonly BalanceSnapshot[],
): Promise<void> {
  for (let offset = 0; offset < snapshots.length; offset += BATCH_SIZE) {
    const chunk = snapshots.slice(offset, offset + BATCH_SIZE);
    let request: BatchWriteCommandInput = {
      RequestItems: {
        [tableName]: chunk.map((snapshot) => ({
          PutRequest: {
            Item: snapshotItem(snapshot),
          },
        })),
      },
    };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await docClient.send(new BatchWriteCommand(request));
      const unprocessed = result.UnprocessedItems?.[tableName];
      if (unprocessed === undefined || unprocessed.length === 0) {
        break;
      }
      request = { RequestItems: { [tableName]: unprocessed } };
    }
  }
}

export async function getLatestKnownSnapshots(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  accountIds: readonly string[],
  asOfDate: string,
): Promise<Map<string, BalanceSnapshot>> {
  const snapshots = new Map<string, BalanceSnapshot>();

  for (const accountId of accountIds) {
    const page = await docClient.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: "PK = :pk AND SK <= :sk",
        ExpressionAttributeValues: {
          ":pk": `ACCOUNT#${accountId}`,
          ":sk": `DATE#${asOfDate}`,
        },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );

    const item = page.Items?.[0];
    if (item === undefined) {
      continue;
    }

    const body: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(item)) {
      if (key === "PK" || key === "SK" || key === "entityType") {
        continue;
      }
      body[key] = value;
    }

    const parsed = BalanceSnapshotSchema.safeParse(body);
    if (parsed.success) {
      snapshots.set(accountId, parsed.data);
    }
  }

  return snapshots;
}

export async function putDailySummary(
  docClient: Pick<DynamoDBDocumentClient, "send">,
  tableName: string,
  summary: DailyBucketSummary,
): Promise<void> {
  const validated = DailyBucketPointSchema.parse(summary);
  const key = dailySummaryKey(summary.date);

  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        ...key,
        ...validated,
      },
    }),
  );
}

export function aggregateBucketTotals(
  snapshots: ReadonlyMap<string, BalanceSnapshot>,
  date: string,
): DailyBucketSummary {
  const byBucket = new Map<Bucket, number>();
  for (const bucket of BucketEnum.options) {
    byBucket.set(bucket, 0);
  }

  for (const snapshot of snapshots.values()) {
    const current = byBucket.get(snapshot.bucket) ?? 0;
    byBucket.set(snapshot.bucket, current + snapshot.balanceCents);
  }

  const buckets: BucketTotal[] = BucketEnum.options.map((bucket) => ({
    bucket,
    totalCents: byBucket.get(bucket) ?? 0,
  }));
  const combinedTotalCents = buckets.reduce((sum, row) => sum + row.totalCents, 0);

  return { date, buckets, combinedTotalCents };
}

function snapshotItem(snapshot: BalanceSnapshot): Record<string, unknown> {
  const key = balanceSnapshotKey(snapshot.accountId, snapshot.date);
  const item: Record<string, unknown> = { ...key, ...snapshot };
  if (snapshot.availableBalanceCents === undefined) {
    delete item.availableBalanceCents;
  }
  return item;
}