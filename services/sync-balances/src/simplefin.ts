import {
  SimpleFinAccountsResponseSchema,
  type SimpleFinAccount,
  type SimpleFinAccountsResponse,
} from "@goal-tracker/shared";

import type { Logger } from "./logger.js";
import { redactText, registerSecret } from "./redact.js";
import type { PartnerId } from "./ssm.js";

const FETCH_TIMEOUT_MS = 15_000;

export interface SimpleFinFetchSuccess {
  ok: true;
  partner: PartnerId;
  response: SimpleFinAccountsResponse;
}

export interface SimpleFinFetchFailure {
  ok: false;
  partner: PartnerId;
  error: string;
}

export type SimpleFinFetchResult = SimpleFinFetchSuccess | SimpleFinFetchFailure;

export function buildAccountsRequest(accessUrl: string): {
  url: string;
  authorization: string;
} {
  const parsed = new URL(accessUrl);
  const username = decodeURIComponent(parsed.username);
  const password = decodeURIComponent(parsed.password);
  if (username.length === 0 || password.length === 0) {
    throw new Error("SimpleFIN access URL is missing credentials");
  }

  parsed.username = "";
  parsed.password = "";
  let pathname = parsed.pathname.replace(/\/$/, "");
  if (!pathname.endsWith("/accounts")) {
    pathname = `${pathname}/accounts`.replace(/\/+/g, "/");
    if (!pathname.startsWith("/")) {
      pathname = `/${pathname}`;
    }
    parsed.pathname = pathname;
  }
  parsed.search = "";
  parsed.searchParams.set("balances-only", "1");

  const credentials = `${username}:${password}`;
  registerSecret(accessUrl);
  registerSecret(credentials);
  const authorization = `Basic ${Buffer.from(credentials, "utf8").toString("base64")}`;
  registerSecret(authorization);

  return { url: parsed.toString(), authorization };
}

export async function fetchPartnerAccounts(
  partner: PartnerId,
  accessUrl: string,
  fetchFn: typeof fetch,
  logger: Logger,
): Promise<SimpleFinFetchResult> {
  let request;
  try {
    request = buildAccountsRequest(accessUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, partner, error: redactText(message) };
  }

  let response: Response;
  try {
    response = await fetchFn(request.url, {
      method: "GET",
      headers: { Authorization: request.authorization },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, partner, error: redactText(`SimpleFIN request failed: ${message}`) };
  }

  if (!response.ok) {
    return {
      ok: false,
      partner,
      error: `SimpleFIN HTTP ${String(response.status)}`,
    };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, partner, error: "SimpleFIN response was not JSON" };
  }

  const parsed = SimpleFinAccountsResponseSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, partner, error: "SimpleFIN response failed validation" };
  }

  logSimpleFinWarnings(partner, parsed.data, logger);
  return { ok: true, partner, response: parsed.data };
}

export function institutionLabel(
  account: SimpleFinAccount,
  response: SimpleFinAccountsResponse,
): string {
  if (account.org?.name !== undefined && account.org.name.length > 0) {
    return account.org.name;
  }
  if (account.org?.domain !== undefined && account.org.domain.length > 0) {
    return account.org.domain;
  }
  const connId = account.conn_id;
  if (connId !== undefined) {
    const connection = response.connections?.find((entry) => entry.conn_id === connId);
    if (connection?.org_name !== undefined && connection.org_name.length > 0) {
      return connection.org_name;
    }
    if (connection?.name !== undefined && connection.name.length > 0) {
      return connection.name;
    }
  }
  return "unknown";
}

function logSimpleFinWarnings(
  partner: PartnerId,
  response: SimpleFinAccountsResponse,
  logger: Logger,
): void {
  for (const message of response.errors ?? []) {
    logger.warn({
      event: "simplefin.error",
      partner,
      message: redactText(message),
    });
  }
  for (const entry of response.errlist ?? []) {
    const payload: Record<string, unknown> = {
      event: "simplefin.error",
      partner,
      message: redactText(entry.msg),
      code: entry.code,
    };
    if (entry.account_id !== undefined) {
      payload.accountId = entry.account_id;
    }
    logger.warn(payload);
  }
}