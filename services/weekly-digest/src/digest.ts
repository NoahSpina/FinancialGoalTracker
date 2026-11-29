import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { SESClient } from "@aws-sdk/client-ses";
import { addIsoDays, toNYDateString } from "@goal-tracker/shared";
import { renderWeeklyDigest } from "@goal-tracker/emails";

import { assembleWeeklyDigest } from "./assemble.js";
import {
  getAccountMappings,
  getDailySummaries,
  getExpectedDeposits,
  getGoals,
  getRecentAccountSnapshots,
} from "./db.js";
import type { Logger } from "./logger.js";
import { dedupeEmails, sendDigestEmail } from "./ses.js";

export interface DigestEnv {
  tableName: string;
  sesFromEmail: string;
  partnerAEmail: string;
  partnerBEmail: string;
  dashboardUrl?: string;
}

export interface DigestDeps {
  docClient: Pick<DynamoDBDocumentClient, "send">;
  sesClient: Pick<SESClient, "send">;
  logger: Logger;
  now: () => Date;
  env: DigestEnv;
}

export type DigestHandlerResult =
  | { status: "no_data"; asOfDate: string }
  | {
      status: "sent";
      asOfDate: string;
      recipientCount: number;
      goalCount: number;
      alertCount: number;
      messageId: string;
    };

const HISTORY_DAYS = 94;

export async function runDigest(deps: DigestDeps): Promise<DigestHandlerResult> {
  deps.logger.info({ event: "digest.started" });

  const windowEnd = toNYDateString(deps.now());
  const windowStart = addIsoDays(windowEnd, -HISTORY_DAYS);

  const [goalsLoad, mappingsLoad, depositsLoad, summariesLoad] = await Promise.all([
    getGoals(deps.docClient, deps.env.tableName),
    getAccountMappings(deps.docClient, deps.env.tableName),
    getExpectedDeposits(deps.docClient, deps.env.tableName),
    getDailySummaries(deps.docClient, deps.env.tableName, windowStart, windowEnd),
  ]);

  for (const rejected of [
    ...goalsLoad.rejected,
    ...mappingsLoad.rejected,
    ...depositsLoad.rejected,
    ...summariesLoad.rejected,
  ]) {
    deps.logger.warn({ event: "digest.invalid_item", pk: rejected.PK, sk: rejected.SK });
  }

  const snapshotsByAccount = new Map<string, Awaited<ReturnType<typeof getRecentAccountSnapshots>>["items"]>();
  for (const deposit of depositsLoad.items) {
    const snapshotStart = addIsoDays(deposit.nextExpectedDate, -14);
    const load = await getRecentAccountSnapshots(
      deps.docClient,
      deps.env.tableName,
      deposit.accountId,
      snapshotStart,
      windowEnd,
    );
    for (const rejected of load.rejected) {
      deps.logger.warn({ event: "digest.invalid_item", pk: rejected.PK, sk: rejected.SK });
    }
    snapshotsByAccount.set(deposit.accountId, load.items);
  }

  const assembled = assembleWeeklyDigest({
    summaries: summariesLoad.items,
    goals: goalsLoad.items,
    deposits: depositsLoad.items,
    accountMappings: mappingsLoad.items,
    snapshotsByAccount,
    now: deps.now(),
  });

  if (assembled.status === "no_data") {
    deps.logger.warn({
      event: "digest.no_data",
      asOfDate: windowEnd,
    });
    return { status: "no_data", asOfDate: windowEnd };
  }

  const renderOptions =
    deps.env.dashboardUrl !== undefined && deps.env.dashboardUrl.length > 0
      ? { dashboardUrl: deps.env.dashboardUrl }
      : undefined;

  const message = await renderWeeklyDigest(assembled.data, renderOptions);
  const recipients = dedupeEmails([deps.env.partnerAEmail, deps.env.partnerBEmail]);
  const messageId = await sendDigestEmail(deps.sesClient, {
    fromEmail: deps.env.sesFromEmail,
    toEmails: recipients,
    message,
  });

  const result: DigestHandlerResult = {
    status: "sent",
    asOfDate: assembled.data.asOfDate,
    recipientCount: recipients.length,
    goalCount: assembled.data.goals.length,
    alertCount: assembled.data.missingDepositAlerts.length,
    messageId,
  };

  deps.logger.info({ event: "digest.sent", ...result });
  return result;
}