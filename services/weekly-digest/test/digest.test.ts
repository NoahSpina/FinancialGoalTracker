import { describe, expect, it } from "vitest";

import { runDigest } from "../src/digest.js";
import {
  buildDailySummaries,
  createRecordingDocClient,
  createRecordingSesClient,
  createTestLogger,
  type RecordedCommand,
  type RecordedEmail,
} from "./helpers.js";

const FIXED_NOW = new Date("2026-11-28T17:30:00.000Z");
const AS_OF_DATE = "2026-11-28";

const baseEnv = {
  tableName: "goal-tracker",
  sesFromEmail: "from@example.com",
  partnerAEmail: "a@example.com",
  partnerBEmail: "b@example.com",
  dashboardUrl: "https://d123.cloudfront.net",
};

const baseGoals = [
  {
    goalId: "house-2028",
    bucket: "house" as const,
    name: "House Fund",
    targetCents: 10_000_000,
    targetDate: "2028-06-01",
  },
];

const baseMappings = [
  {
    accountId: "chk-joint",
    owner: "joint" as const,
    bucket: "checking" as const,
    displayName: "Joint Checking",
    active: true,
  },
];

describe("runDigest", () => {
  it("sends a digest on the happy path with no write commands", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 95, 3_000_000, 5_000);
    const commands: RecordedCommand[] = [];
    let email: RecordedEmail | undefined;

    const result = await runDigest({
      docClient: createRecordingDocClient(
        {
          goals: baseGoals,
          accountMappings: baseMappings,
          deposits: [],
          summaries,
        },
        (cmd) => commands.push(cmd),
      ),
      sesClient: createRecordingSesClient((record) => {
        email = record;
      }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(result.status).toBe("sent");
    if (result.status !== "sent") {
      return;
    }
    expect(result.asOfDate).toBe(AS_OF_DATE);
    expect(result.recipientCount).toBe(2);
    expect(result.goalCount).toBe(1);
    expect(result.messageId).toBe("test-message-id");

    expect(commands.every((cmd) => cmd.name === "QueryCommand")).toBe(true);
    expect(commands.some((cmd) => cmd.name === "PutCommand")).toBe(false);

    expect(email?.input.Source).toBe(baseEnv.sesFromEmail);
    expect(email?.input.Destination?.ToAddresses).toEqual(["a@example.com", "b@example.com"]);
    expect(email?.input.Message?.Subject?.Data).toContain("House Fund");
    expect(email?.input.Message?.Body?.Html?.Data?.length).toBeGreaterThan(100);
    expect(email?.input.Message?.Body?.Text?.Data?.length).toBeGreaterThan(50);
  });

  it("sends email with null deltas when only two summary days exist", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 2, 500_000, 25_000);
    let email: RecordedEmail | undefined;

    const result = await runDigest({
      docClient: createRecordingDocClient({ goals: baseGoals, summaries }),
      sesClient: createRecordingSesClient((record) => {
        email = record;
      }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(result.status).toBe("sent");
    const text = email?.input.Message?.Body?.Text?.Data ?? "";
    expect(text).toContain("Building history");
  });

  it("exits without SES when there is no summary data", async () => {
    const logger = createTestLogger();
    let sendCount = 0;

    const result = await runDigest({
      docClient: createRecordingDocClient({ goals: baseGoals, summaries: [] }),
      sesClient: createRecordingSesClient(() => {
        sendCount += 1;
      }),
      logger,
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(result).toEqual({ status: "no_data", asOfDate: AS_OF_DATE });
    expect(sendCount).toBe(0);
    expect(logger.lines.some((line) => line.payload.event === "digest.no_data")).toBe(true);
  });

  it("includes missing-deposit display name in the rendered email", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 30, 1_000_000, 0);
    const snapshots = [
      {
        accountId: "chk-joint",
        owner: "joint" as const,
        bucket: "checking" as const,
        date: "2026-11-18",
        balanceCents: 100_000,
        syncedAt: "2026-11-18T12:00:00.000Z",
      },
      {
        accountId: "chk-joint",
        owner: "joint" as const,
        bucket: "checking" as const,
        date: "2026-11-25",
        balanceCents: 100_000,
        syncedAt: "2026-11-25T12:00:00.000Z",
      },
    ];

    let email: RecordedEmail | undefined;
    const result = await runDigest({
      docClient: createRecordingDocClient({
        goals: baseGoals,
        accountMappings: baseMappings,
        deposits: [
          {
            accountId: "chk-joint",
            expectedAmountCents: 250_000,
            cadence: "biweekly",
            nextExpectedDate: "2026-11-20",
            graceDays: 2,
          },
        ],
        summaries,
        snapshotsByAccount: new Map([["chk-joint", snapshots]]),
      }),
      sesClient: createRecordingSesClient((record) => {
        email = record;
      }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: baseEnv,
    });

    expect(result.status).toBe("sent");
    if (result.status === "sent") {
      expect(result.alertCount).toBe(1);
    }
    const html = email?.input.Message?.Body?.Html?.Data ?? "";
    const text = email?.input.Message?.Body?.Text?.Data ?? "";
    expect(html).toContain("Joint Checking");
    expect(text).toContain("Joint Checking");
  });

  it("deduplicates recipients when partner emails match", async () => {
    const summaries = buildDailySummaries(AS_OF_DATE, 10, 1_000_000, 0);
    let email: RecordedEmail | undefined;

    await runDigest({
      docClient: createRecordingDocClient({ goals: baseGoals, summaries }),
      sesClient: createRecordingSesClient((record) => {
        email = record;
      }),
      logger: createTestLogger(),
      now: () => FIXED_NOW,
      env: {
        ...baseEnv,
        partnerBEmail: "A@example.com",
        partnerAEmail: "a@example.com",
      },
    });

    expect(email?.input.Destination?.ToAddresses).toEqual(["a@example.com"]);
  });
});