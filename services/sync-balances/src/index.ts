import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { SSMClient } from "@aws-sdk/client-ssm";

import { createLogger } from "./logger.js";
import { type SyncEnv, runSync } from "./sync.js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function loadSyncEnv(): SyncEnv {
  return {
    tableName: requireEnv("TABLE_NAME"),
    partnerAParameterName: process.env.SIMPLEFIN_PARTNER_A_PARAMETER_NAME ?? "",
    partnerBParameterName: process.env.SIMPLEFIN_PARTNER_B_PARAMETER_NAME ?? "",
  };
}

export async function handler(): Promise<unknown> {
  const env = loadSyncEnv();
  const ssmClient = new SSMClient({});
  const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

  return runSync({
    ssmClient,
    docClient,
    fetchFn: fetch,
    now: () => new Date(),
    logger: createLogger(),
    env,
  });
}