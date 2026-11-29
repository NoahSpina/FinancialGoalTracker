import { describe, expect, it, vi } from "vitest";

import { parseSeedDocument, seedConfig } from "../scripts/seed-config.js";

describe("seed-config", () => {
  it("rejects malformed account mappings before DynamoDB writes", async () => {
    expect(() =>
      parseSeedDocument({
        accounts: [{ accountId: "", owner: "partner_a", bucket: "house", displayName: "X", active: true }],
        goals: [],
        deposits: [],
      }),
    ).toThrow(/accounts/);

    const send = vi.fn();
    await expect(
      seedConfig({
        tableName: "goal-tracker",
        document: {
          accounts: [],
          goals: [],
          deposits: [],
        },
        docClient: { send },
        dryRun: false,
      }),
    ).resolves.toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("supports dry-run with validated keys only", async () => {
    const send = vi.fn();
    const keys = await seedConfig({
      tableName: "goal-tracker",
      dryRun: true,
      docClient: { send },
      document: parseSeedDocument({
        accounts: [
          {
            accountId: "act-1",
            owner: "partner_a",
            bucket: "house",
            displayName: "House",
            active: true,
          },
        ],
        goals: [
          {
            goalId: "g-1",
            bucket: "house",
            name: "House",
            targetCents: 100,
            targetDate: "2028-01-01",
          },
        ],
        deposits: [
          {
            accountId: "act-1",
            expectedAmountCents: 100,
            cadence: "monthly",
            nextExpectedDate: "2026-12-01",
          },
        ],
      }),
    });

    expect(send).not.toHaveBeenCalled();
    expect(keys).toEqual([
      { PK: "CONFIG#ACCOUNTS", SK: "ACCOUNT#act-1", entityType: "ACCOUNT_MAPPING" },
      { PK: "CONFIG#GOALS", SK: "GOAL#g-1", entityType: "GOAL_CONFIG" },
      { PK: "CONFIG#DEPOSITS", SK: "DEPOSIT#act-1", entityType: "EXPECTED_DEPOSIT" },
    ]);
  });

  it("writes config items when not in dry-run", async () => {
    const send = vi.fn(async () => ({}));
    const document = parseSeedDocument({
      accounts: [
        {
          accountId: "act-1",
          owner: "partner_a",
          bucket: "house",
          displayName: "House",
          active: true,
        },
      ],
      goals: [],
      deposits: [],
    });

    await seedConfig({
      tableName: "goal-tracker",
      document,
      docClient: { send },
      dryRun: false,
    });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    const calls = send.mock.calls as unknown[][];
    const command = calls[0]![0] as {
      input: { Item: { PK: string; SK: string } };
    };
    expect(command.input.Item.PK).toBe("CONFIG#ACCOUNTS");
    expect(command.input.Item.SK).toBe("ACCOUNT#act-1");
  });
});