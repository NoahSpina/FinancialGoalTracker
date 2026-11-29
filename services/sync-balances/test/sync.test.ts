import { describe, expect, it, vi } from "vitest";

import type { BalanceSnapshot } from "@goal-tracker/shared";

import { runSync } from "../src/sync.js";
import {
  createRecordingDocClient,
  createSsmClient,
  createTestLogger,
  loadFixture,
  type RecordedCommand,
} from "./helpers.js";

function commandInput(command: RecordedCommand | undefined): Record<string, unknown> {
  return (command?.input ?? {}) as Record<string, unknown>;
}

const FIXED_NOW = new Date("2026-11-28T17:30:00.000Z");
const AS_OF_DATE = "2026-11-28";

const PARTNER_A_URL = "https://partner-a:secret-a@bridge.example.invalid/simplefin";
const PARTNER_B_URL = "https://partner-b:secret-b@bridge.example.invalid/simplefin";

const baseMappings = [
  {
    accountId: "act-house-a",
    owner: "partner_a" as const,
    bucket: "house" as const,
    displayName: "House",
    active: true,
  },
  {
    accountId: "act-travel-b",
    owner: "partner_b" as const,
    bucket: "travel" as const,
    displayName: "Travel",
    active: true,
  },
  {
    accountId: "act-inactive",
    owner: "partner_a" as const,
    bucket: "emergency" as const,
    displayName: "Inactive",
    active: false,
  },
];

function baseEnv() {
  return {
    tableName: "goal-tracker",
    partnerAParameterName: "/goal-tracker/simplefin/partner-a-url",
    partnerBParameterName: "/goal-tracker/simplefin/partner-b-url",
  };
}

describe("runSync", () => {
  it("maps active accounts and logs unmapped accounts without failing", async () => {
    const logger = createTestLogger();
    const writes: RecordedCommand[] = [];
    const originalFixture = loadFixture<unknown>("original-simplefin.json");
    const bridgeFixture = loadFixture<unknown>("bridge-simplefin.json");

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => originalFixture,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => bridgeFixture,
      }) as unknown as typeof fetch;

    const result = await runSync({
      ssmClient: createSsmClient({
        parameters: [
          { Name: "/goal-tracker/simplefin/partner-a-url", Value: PARTNER_A_URL },
          { Name: "/goal-tracker/simplefin/partner-b-url", Value: PARTNER_B_URL },
        ],
      }),
      docClient: createRecordingDocClient({
        accountMappings: baseMappings,
        onWrite: (command) => writes.push(command),
      }),
      fetchFn,
      now: () => FIXED_NOW,
      logger,
      env: baseEnv(),
    });

    expect(result.syncedAccountsCount).toBe(2);
    expect(result.unmappedAccountsCount).toBe(1);
    expect(
      logger.lines.some(
        (line) => line.payload.event === "unmapped_account" && line.payload.accountId === "act-unmapped",
      ),
    ).toBe(true);

    const batch = writes.find((command) => command.name === "BatchWriteCommand");
    const items =
      batch === undefined
        ? []
        : Object.values(
            (commandInput(batch).RequestItems as Record<
              string,
              Array<{ PutRequest?: { Item?: Record<string, unknown> } }>
            >) ?? {},
          )[0]?.map((entry) => entry.PutRequest?.Item) ?? [];

    expect(items.some((item) => item?.accountId === "act-house-a" && item.bucket === "house")).toBe(true);
    expect(items.some((item) => item?.accountId === "act-travel-b" && item.balanceCents === -15025)).toBe(
      true,
    );
    expect(items.some((item) => item?.accountId === "act-inactive")).toBe(false);
    expect(items.find((item) => item?.accountId === "act-house-a")?.availableBalanceCents).toBe(240000);
    expect(items.find((item) => item?.accountId === "act-travel-b")?.availableBalanceCents).toBeUndefined();
  });

  it("is idempotent for the same New York date", async () => {
    const originalFixture = loadFixture<unknown>("original-simplefin.json");
    const bridgeFixture = loadFixture<unknown>("bridge-simplefin.json");
    const firstWrites: RecordedCommand[] = [];
    const secondWrites: RecordedCommand[] = [];

    async function runOnce(target: RecordedCommand[]): Promise<void> {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => originalFixture })
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => bridgeFixture }) as unknown as typeof fetch;

      await runSync({
        ssmClient: createSsmClient({
          parameters: [
            { Name: "/goal-tracker/simplefin/partner-a-url", Value: PARTNER_A_URL },
            { Name: "/goal-tracker/simplefin/partner-b-url", Value: PARTNER_B_URL },
          ],
        }),
        docClient: createRecordingDocClient({
          accountMappings: baseMappings,
          onWrite: (command) => target.push(command),
        }),
        fetchFn,
        now: () => FIXED_NOW,
        logger: createTestLogger(),
        env: baseEnv(),
      });
    }

    await runOnce(firstWrites);
    await runOnce(secondWrites);

    const firstBatch = JSON.stringify(firstWrites.filter((entry) => entry.name === "BatchWriteCommand"));
    const secondBatch = JSON.stringify(secondWrites.filter((entry) => entry.name === "BatchWriteCommand"));
    expect(secondBatch).toBe(firstBatch);

    const findSummary = (commands: RecordedCommand[]) => {
      const match = commands.find(
        (entry) =>
          entry.name === "PutCommand" &&
          (commandInput(entry).Item as Record<string, unknown> | undefined)?.PK === "SUMMARY#DAILY",
      );
      return match === undefined
        ? undefined
        : (commandInput(match).Item as Record<string, unknown> | undefined);
    };
    const firstSummary = findSummary(firstWrites);
    const secondSummary = findSummary(secondWrites);
    expect(secondSummary).toEqual(firstSummary);
    expect(firstSummary).toMatchObject({
      PK: "SUMMARY#DAILY",
      SK: `DATE#${AS_OF_DATE}`,
      combinedTotalCents: 234975,
    });
  });

  it("carries forward partner B snapshots when partner B fails", async () => {
    const logger = createTestLogger();
    const prior: BalanceSnapshot = {
      accountId: "act-travel-b",
      owner: "partner_b",
      bucket: "travel",
      date: "2026-11-27",
      balanceCents: 50000,
      syncedAt: "2026-11-27T12:00:00.000Z",
    };

    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => loadFixture("original-simplefin.json"),
      })
      .mockRejectedValueOnce(new Error("The operation was aborted")) as unknown as typeof fetch;

    const writes: RecordedCommand[] = [];
    const result = await runSync({
      ssmClient: createSsmClient({
        parameters: [
          { Name: "/goal-tracker/simplefin/partner-a-url", Value: PARTNER_A_URL },
          { Name: "/goal-tracker/simplefin/partner-b-url", Value: PARTNER_B_URL },
        ],
      }),
      docClient: createRecordingDocClient({
        accountMappings: baseMappings,
        priorSnapshots: new Map([["act-travel-b", prior]]),
        onWrite: (command) => writes.push(command),
      }),
      fetchFn,
      now: () => FIXED_NOW,
      logger,
      env: baseEnv(),
    });

    expect(result.partnerStatuses.find((entry) => entry.partner === "partner_b")?.status).toBe("failed");

    const summaryCommand = writes.find(
      (entry) =>
        entry.name === "PutCommand" &&
        (commandInput(entry).Item as Record<string, unknown> | undefined)?.PK === "SUMMARY#DAILY",
    );
    const summaryWrite = summaryCommand === undefined
      ? undefined
      : (commandInput(summaryCommand).Item as Record<string, unknown> | undefined);

    expect(summaryWrite?.combinedTotalCents).toBe(250_000 + 50_000);
    const logged = logger.lines.map((line) => JSON.stringify(line.payload)).join("\n");
    expect(logged).not.toContain("secret-b");
    expect(logged).not.toContain("secret-a");
  });

  it("throws when all configured partners fail without writing snapshots", async () => {
    const writes: RecordedCommand[] = [];
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) }) as unknown as typeof fetch;

    await expect(
      runSync({
        ssmClient: createSsmClient({
          parameters: [
            { Name: "/goal-tracker/simplefin/partner-a-url", Value: PARTNER_A_URL },
            { Name: "/goal-tracker/simplefin/partner-b-url", Value: PARTNER_B_URL },
          ],
        }),
        docClient: createRecordingDocClient({
          accountMappings: baseMappings,
          onWrite: (command) => writes.push(command),
        }),
        fetchFn,
        now: () => FIXED_NOW,
        logger: createTestLogger(),
        env: baseEnv(),
      }),
    ).rejects.toThrow(/All configured SimpleFIN partners failed/);

    expect(writes.some((entry) => entry.name === "BatchWriteCommand")).toBe(false);
    expect(writes.some((entry) => entry.name === "PutCommand")).toBe(false);
  });

  it("throws when no credentials exist in Parameter Store", async () => {
    await expect(
      runSync({
        ssmClient: createSsmClient({
          parameters: [],
          invalid: [
            "/goal-tracker/simplefin/partner-a-url",
            "/goal-tracker/simplefin/partner-b-url",
          ],
        }),
        docClient: createRecordingDocClient({ accountMappings: baseMappings }),
        fetchFn: vi.fn() as unknown as typeof fetch,
        now: () => FIXED_NOW,
        logger: createTestLogger(),
        env: baseEnv(),
      }),
    ).rejects.toThrow(/No SimpleFIN credentials/);
  });

  it("syncs the configured partner when the other parameter is missing", async () => {
    const result = await runSync({
      ssmClient: createSsmClient({
        parameters: [{ Name: "/goal-tracker/simplefin/partner-a-url", Value: PARTNER_A_URL }],
        invalid: ["/goal-tracker/simplefin/partner-b-url"],
      }),
      docClient: createRecordingDocClient({ accountMappings: baseMappings }),
      fetchFn: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => loadFixture("original-simplefin.json"),
      }) as unknown as typeof fetch,
      now: () => FIXED_NOW,
      logger: createTestLogger(),
      env: baseEnv(),
    });

    expect(result.syncedAccountsCount).toBe(1);
    expect(result.partnerStatuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ partner: "partner_a", status: "ok" }),
        expect.objectContaining({ partner: "partner_b", status: "skipped" }),
      ]),
    );
  });
});