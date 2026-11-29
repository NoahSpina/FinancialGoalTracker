import {
  MoneyParseError,
  parseDollarsToCents,
  toNYDateString,
  type BalanceSnapshot,
  type Owner,
  type SimpleFinAccount,
  type SimpleFinAccountsResponse,
} from "@goal-tracker/shared";

import {
  aggregateBucketTotals,
  getAccountMappings,
  getLatestKnownSnapshots,
  putBalanceSnapshots,
  putDailySummary,
} from "./db.js";
import type { Logger } from "./logger.js";
import { redactText } from "./redact.js";
import { fetchPartnerAccounts, institutionLabel } from "./simplefin.js";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { SSMClient } from "@aws-sdk/client-ssm";

import { loadPartnerCredentials, type PartnerCredential, type PartnerId } from "./ssm.js";

export interface SyncEnv {
  tableName: string;
  partnerAParameterName: string;
  partnerBParameterName: string;
}

export interface SyncDeps {
  ssmClient: Pick<SSMClient, "send">;
  docClient: Pick<DynamoDBDocumentClient, "send">;
  fetchFn: typeof fetch;
  now: () => Date;
  logger: Logger;
  env: SyncEnv;
}

export interface PartnerStatusOk {
  partner: PartnerId;
  status: "ok";
  accountCount: number;
}

export interface PartnerStatusSkipped {
  partner: PartnerId;
  status: "skipped";
  reason: "parameter_missing";
}

export interface PartnerStatusFailed {
  partner: PartnerId;
  status: "failed";
  error: string;
}

export type PartnerStatus = PartnerStatusOk | PartnerStatusSkipped | PartnerStatusFailed;

export interface SyncResult {
  asOfDate: string;
  syncedAccountsCount: number;
  unmappedAccountsCount: number;
  partnerStatuses: PartnerStatus[];
  warningsCount: number;
}

const PARTNER_ORDER: PartnerId[] = ["partner_a", "partner_b"];

export async function runSync(deps: SyncDeps): Promise<SyncResult> {
  const asOfDate = toNYDateString(deps.now());
  const syncedAt = deps.now().toISOString();
  const { active: mappings, inactiveIds } = await getAccountMappings(deps.docClient, deps.env.tableName);

  let credentials: PartnerCredential[];
  try {
    credentials = await loadPartnerCredentials(deps.ssmClient, deps.env, deps.logger);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deps.logger.error({ event: "sync.failed", asOfDate, reason: redactText(message) });
    throw new Error(redactText(message));
  }

  const credentialByPartner = new Map(credentials.map((entry) => [entry.partner, entry]));
  const configuredPartners = PARTNER_ORDER.filter((partner) => {
    const name =
      partner === "partner_a"
        ? deps.env.partnerAParameterName
        : deps.env.partnerBParameterName;
    return name.length > 0;
  });

  const fetchOutcomes = await Promise.allSettled(
    credentials.map(async (credential) =>
      fetchPartnerAccounts(credential.partner, credential.accessUrl, deps.fetchFn, deps.logger),
    ),
  );

  const partnerStatuses: PartnerStatus[] = [];
  const successfulFetches: Array<{
    partner: PartnerId;
    accounts: SimpleFinAccount[];
    response: SimpleFinAccountsResponse;
  }> = [];
  const failedPartners = new Set<PartnerId>();

  for (const partner of configuredPartners) {
    if (!credentialByPartner.has(partner)) {
      partnerStatuses.push({ partner, status: "skipped", reason: "parameter_missing" });
      failedPartners.add(partner);
      continue;
    }

    const index = credentials.findIndex((entry) => entry.partner === partner);
    const outcome = fetchOutcomes[index];
    if (outcome === undefined) {
      partnerStatuses.push({ partner, status: "failed", error: "SimpleFIN fetch did not run" });
      failedPartners.add(partner);
      continue;
    }

    if (outcome.status === "rejected") {
      const message = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      const error = redactText(message);
      partnerStatuses.push({ partner, status: "failed", error });
      deps.logger.warn({ event: "simplefin.partner_failed", partner, error });
      failedPartners.add(partner);
      continue;
    }

    const result = outcome.value;
    if (!result.ok) {
      partnerStatuses.push({ partner, status: "failed", error: result.error });
      deps.logger.warn({ event: "simplefin.partner_failed", partner, error: result.error });
      failedPartners.add(partner);
      continue;
    }

    successfulFetches.push({
      partner,
      accounts: result.response.accounts,
      response: result.response,
    });
    partnerStatuses.push({
      partner,
      status: "ok",
      accountCount: result.response.accounts.length,
    });
  }

  const partnersWithCredentials = credentials.map((entry) => entry.partner);
  const everyCredentialFailed =
    partnersWithCredentials.length > 0 &&
    partnersWithCredentials.every((partner) => failedPartners.has(partner));

  if (everyCredentialFailed) {
    deps.logger.error({
      event: "sync.failed",
      asOfDate,
      reason: "all_configured_partners_failed",
      partnerStatuses,
    });
    throw new Error("All configured SimpleFIN partners failed to fetch");
  }

  let unmappedAccountsCount = 0;
  const newSnapshots: BalanceSnapshot[] = [];
  const syncedAccountIds = new Set<string>();

  for (const { partner, accounts, response } of successfulFetches) {
    for (const account of accounts) {
      const mapping = mappings.get(account.id);
      if (mapping === undefined) {
        if (inactiveIds.has(account.id)) {
          continue;
        }
        unmappedAccountsCount += 1;
        const org = institutionLabel(account, response);
        deps.logger.info({
          event: "unmapped_account",
          accountId: account.id,
          name: account.name,
          org,
          partner,
        });
        continue;
      }

      if (!mapping.active) {
        continue;
      }

      if (account.currency !== "USD") {
        deps.logger.warn({
          event: "sync.non_usd_account",
          accountId: account.id,
          currency: account.currency,
          partner,
        });
        continue;
      }

      let balanceCents: number;
      let availableBalanceCents: number | undefined;
      try {
        balanceCents = parseDollarsToCents(account.balance);
        const available = account["available-balance"];
        if (available !== undefined) {
          availableBalanceCents = parseDollarsToCents(available);
        }
      } catch (error) {
        const message = error instanceof MoneyParseError ? error.message : String(error);
        deps.logger.warn({
          event: "sync.invalid_balance",
          accountId: account.id,
          partner,
          error: redactText(message),
        });
        continue;
      }

      const snapshot: BalanceSnapshot = {
        accountId: mapping.accountId,
        owner: mapping.owner,
        bucket: mapping.bucket,
        date: asOfDate,
        balanceCents,
        syncedAt,
      };
      if (availableBalanceCents !== undefined) {
        snapshot.availableBalanceCents = availableBalanceCents;
      }

      newSnapshots.push(snapshot);
      syncedAccountIds.add(mapping.accountId);
    }
  }

  if (newSnapshots.length > 0) {
    await putBalanceSnapshots(deps.docClient, deps.env.tableName, newSnapshots);
  }

  const carryForwardIds: string[] = [];
  for (const [accountId, mapping] of mappings) {
    if (syncedAccountIds.has(accountId)) {
      continue;
    }
    if (!shouldCarryForward(mapping.owner, failedPartners)) {
      continue;
    }
    carryForwardIds.push(accountId);
  }

  const priorSnapshots =
    carryForwardIds.length > 0
      ? await getLatestKnownSnapshots(deps.docClient, deps.env.tableName, carryForwardIds, asOfDate)
      : new Map<string, BalanceSnapshot>();

  const totalsByAccount = new Map<string, BalanceSnapshot>();
  for (const snapshot of newSnapshots) {
    totalsByAccount.set(snapshot.accountId, snapshot);
  }
  for (const [accountId, snapshot] of priorSnapshots) {
    if (!totalsByAccount.has(accountId)) {
      totalsByAccount.set(accountId, snapshot);
    }
  }

  const aggregate = aggregateBucketTotals(totalsByAccount, asOfDate);
  await putDailySummary(deps.docClient, deps.env.tableName, aggregate);

  const result: SyncResult = {
    asOfDate,
    syncedAccountsCount: newSnapshots.length,
    unmappedAccountsCount,
    partnerStatuses,
    warningsCount: deps.logger.getWarningCount(),
  };

  deps.logger.info({ event: "sync.complete", ...result });
  return result;
}

function shouldCarryForward(owner: Owner, failedPartners: ReadonlySet<PartnerId>): boolean {
  if (owner === "partner_a") {
    return failedPartners.has("partner_a");
  }
  if (owner === "partner_b") {
    return failedPartners.has("partner_b");
  }
  return failedPartners.size > 0;
}