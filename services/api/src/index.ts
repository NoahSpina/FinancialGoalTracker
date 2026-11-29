import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";

import { handleRequest, type ApiEnv } from "./handler.js";
import { createLogger } from "./logger.js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function loadApiEnv(): ApiEnv {
  return {
    tableName: requireEnv("TABLE_NAME"),
  };
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const env = loadApiEnv();
  const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

  return handleRequest(event, {
    docClient,
    logger: createLogger(),
    now: () => new Date(),
    env,
  });
}