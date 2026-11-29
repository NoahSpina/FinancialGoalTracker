import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { SESClient } from "@aws-sdk/client-ses";

import { runDigest, type DigestEnv } from "./digest.js";
import { createLogger } from "./logger.js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function loadDigestEnv(): DigestEnv {
  const dashboardUrl = process.env.DASHBOARD_URL;
  const env: DigestEnv = {
    tableName: requireEnv("TABLE_NAME"),
    sesFromEmail: requireEnv("SES_FROM_EMAIL"),
    partnerAEmail: requireEnv("PARTNER_A_EMAIL"),
    partnerBEmail: requireEnv("PARTNER_B_EMAIL"),
  };
  if (dashboardUrl !== undefined && dashboardUrl.length > 0) {
    env.dashboardUrl = dashboardUrl;
  }
  return env;
}

export async function handler(): Promise<unknown> {
  const env = loadDigestEnv();
  const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  const sesClient = new SESClient({});

  return runDigest({
    docClient,
    sesClient,
    now: () => new Date(),
    logger: createLogger(),
    env,
  });
}