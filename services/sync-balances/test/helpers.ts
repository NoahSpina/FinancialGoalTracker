import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { SSMClient } from "@aws-sdk/client-ssm";
import type { AccountMapping, BalanceSnapshot } from "@goal-tracker/shared";

import type { Logger } from "../src/logger.js";

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

export function loadFixture<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(fixtureDir, name), "utf8")) as T;
}

export function createTestLogger(): Logger & { lines: Array<{ level: string; payload: Record<string, unknown> }> } {
  const lines: Array<{ level: string; payload: Record<string, unknown> }> = [];
  let warnings = 0;

  return {
    lines,
    info(payload) {
      lines.push({ level: "info", payload });
    },
    warn(payload) {
      warnings += 1;
      lines.push({ level: "warn", payload });
    },
    error(payload) {
      lines.push({ level: "error", payload });
    },
    getWarningCount() {
      return warnings;
    },
  };
}

export interface RecordedCommand {
  name: string;
  input: unknown;
}

export function createRecordingDocClient(handlers: {
  accountMappings?: AccountMapping[];
  priorSnapshots?: Map<string, BalanceSnapshot>;
  onWrite?: (command: RecordedCommand) => void;
}): Pick<DynamoDBDocumentClient, "send"> {
  const putItems: unknown[] = [];
  const batchItems: unknown[] = [];

  return {
    async send(command) {
      const typed = command as { constructor: { name: string }; input?: Record<string, unknown> };
      const name = typed.constructor.name;
      const input = typed.input ?? {};
      handlers.onWrite?.({ name, input });

      if (name === "QueryCommand") {
        const pk = input.KeyConditionExpression as string | undefined;
        const values = input.ExpressionAttributeValues as Record<string, string> | undefined;
        if (pk?.includes("PK = :pk") && values?.[":pk"] === "CONFIG#ACCOUNTS") {
          return {
            Items: (handlers.accountMappings ?? []).map((mapping) => ({
              PK: "CONFIG#ACCOUNTS",
              SK: `ACCOUNT#${mapping.accountId}`,
              entityType: "ACCOUNT_MAPPING",
              ...mapping,
            })),
          };
        }

        const accountPk = values?.[":pk"];
        if (accountPk?.startsWith("ACCOUNT#")) {
          const accountId = accountPk.slice("ACCOUNT#".length);
          const prior = handlers.priorSnapshots?.get(accountId);
          if (prior === undefined) {
            return { Items: [] };
          }
          return {
            Items: [
              {
                PK: accountPk,
                SK: `DATE#${prior.date}`,
                entityType: "BALANCE_SNAPSHOT",
                ...prior,
              },
            ],
          };
        }
      }

      if (name === "BatchWriteCommand") {
        const tableName = Object.keys(
          (input.RequestItems as Record<string, unknown>) ?? {},
        )[0];
        const requests =
          tableName === undefined
            ? []
            : ((input.RequestItems as Record<string, Array<{ PutRequest?: { Item?: unknown } }>>)[
                tableName
              ] ?? []);
        for (const request of requests) {
          batchItems.push(request.PutRequest?.Item);
        }
        return { UnprocessedItems: {} };
      }

      if (name === "PutCommand") {
        putItems.push(input.Item);
      }

      return {};
    },
  } as Pick<DynamoDBDocumentClient, "send">;
}

export function createSsmClient(response: {
  parameters?: Array<{ Name: string; Value: string }>;
  invalid?: string[];
}): Pick<SSMClient, "send"> {
  return {
    async send() {
      return {
        Parameters: response.parameters ?? [],
        InvalidParameters: response.invalid ?? [],
      };
    },
  } as Pick<SSMClient, "send">;
}