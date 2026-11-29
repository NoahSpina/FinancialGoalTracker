import { readFileSync } from "node:fs";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import {
  AccountMappingSchema,
  ExpectedDepositSchema,
  GoalConfigSchema,
  accountMappingKey,
  expectedDepositKey,
  goalConfigKey,
  type AccountMapping,
  type ExpectedDeposit,
  type GoalConfig,
} from "@goal-tracker/shared";

export interface SeedDocument {
  accounts: AccountMapping[];
  goals: GoalConfig[];
  deposits: ExpectedDeposit[];
}

export interface SeedConfigDeps {
  tableName: string;
  document: SeedDocument;
  docClient: Pick<DynamoDBDocumentClient, "send">;
  dryRun: boolean;
}

export interface SeedKeyRef {
  PK: string;
  SK: string;
  entityType: string;
}

export function parseSeedDocument(raw: unknown): SeedDocument {
  if (raw === null || typeof raw !== "object") {
    throw new Error("Seed file must be a JSON object");
  }
  const body = raw as Record<string, unknown>;
  const accounts = parseArray(body.accounts, AccountMappingSchema, "accounts");
  const goals = parseArray(body.goals, GoalConfigSchema, "goals");
  const deposits = parseArray(body.deposits, ExpectedDepositSchema, "deposits");
  return { accounts, goals, deposits };
}

export function seedKeys(document: SeedDocument): SeedKeyRef[] {
  const keys: SeedKeyRef[] = [];
  for (const account of document.accounts) {
    const key = accountMappingKey(account.accountId);
    keys.push({ PK: key.PK, SK: key.SK, entityType: key.entityType });
  }
  for (const goal of document.goals) {
    const key = goalConfigKey(goal.goalId);
    keys.push({ PK: key.PK, SK: key.SK, entityType: key.entityType });
  }
  for (const deposit of document.deposits) {
    const key = expectedDepositKey(deposit.accountId);
    keys.push({ PK: key.PK, SK: key.SK, entityType: key.entityType });
  }
  return keys;
}

export async function seedConfig(deps: SeedConfigDeps): Promise<SeedKeyRef[]> {
  const keys = seedKeys(deps.document);
  if (deps.dryRun) {
    return keys;
  }

  for (const account of deps.document.accounts) {
    await deps.docClient.send(
      new PutCommand({
        TableName: deps.tableName,
        Item: { ...accountMappingKey(account.accountId), ...account },
      }),
    );
  }
  for (const goal of deps.document.goals) {
    await deps.docClient.send(
      new PutCommand({
        TableName: deps.tableName,
        Item: { ...goalConfigKey(goal.goalId), ...goal },
      }),
    );
  }
  for (const deposit of deps.document.deposits) {
    await deps.docClient.send(
      new PutCommand({
        TableName: deps.tableName,
        Item: { ...expectedDepositKey(deposit.accountId), ...deposit },
      }),
    );
  }

  return keys;
}

function parseArray<T>(
  value: unknown,
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T; error?: { issues: unknown[] } } },
  label: string,
): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`Seed file field "${label}" must be an array`);
  }
  const out: T[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const parsed = schema.safeParse(value[index]);
    if (!parsed.success) {
      throw new Error(`Invalid ${label}[${String(index)}]: ${JSON.stringify(parsed.error?.issues ?? [])}`);
    }
    out.push(parsed.data as T);
  }
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const fileArg = args.find((arg) => arg !== "--dry-run");
  if (fileArg === undefined) {
    console.error("Usage: seed <config.json> [--dry-run]");
    process.exit(1);
  }

  const tableName = process.env.TABLE_NAME;
  if (tableName === undefined || tableName.length === 0) {
    console.error("TABLE_NAME is required");
    process.exit(1);
  }

  const raw = JSON.parse(readFileSync(fileArg, "utf8")) as unknown;
  const document = parseSeedDocument(raw);
  const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const keys = await seedConfig({ tableName, document, docClient, dryRun });

  for (const key of keys) {
    console.log(JSON.stringify(key));
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && /seed-config\.(ts|js)$/.test(invoked)) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}