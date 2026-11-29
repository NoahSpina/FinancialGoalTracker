import {
  DashboardResponseSchema,
  GoalConfigSchema,
  type DashboardResponse,
  type GoalConfig,
} from "@goal-tracker/shared";

import { getIdToken, signOut } from "./auth";
import { apiBaseUrl, isMockMode } from "./env";
import { mockDeleteGoal, mockFetchDashboard, mockUpsertGoal } from "./mock-data";

export class SessionExpiredError extends Error {
  override name = "SessionExpiredError";

  constructor() {
    super("Your session expired. Sign in again.");
  }
}

export class ApiRequestError extends Error {
  override name = "ApiRequestError";
  readonly status: number;
  readonly issues?: { path: string; message: string }[];

  constructor(message: string, status: number, issues?: { path: string; message: string }[]) {
    super(message);
    this.status = status;
    this.issues = issues;
  }
}

async function authHeaders(): Promise<HeadersInit> {
  const token = await getIdToken();
  if (token === null || token.length === 0) {
    throw new SessionExpiredError();
  }
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
}

async function parseErrorBody(
  response: Response,
): Promise<{ error?: string; issues?: { path: string; message: string }[] }> {
  try {
    return (await response.json()) as {
      error?: string;
      issues?: { path: string; message: string }[];
    };
  } catch {
    return {};
  }
}

async function handleResponse(response: Response): Promise<Response> {
  if (response.status === 401) {
    signOut();
    throw new SessionExpiredError();
  }
  if (!response.ok) {
    const body = await parseErrorBody(response);
    throw new ApiRequestError(body.error ?? `Request failed (${response.status})`, response.status, body.issues);
  }
  return response;
}

export async function fetchDashboard(days: number): Promise<DashboardResponse> {
  if (isMockMode()) {
    return mockFetchDashboard(days);
  }

  const url = `${apiBaseUrl()}/dashboard?days=${encodeURIComponent(String(days))}`;
  const headers = await authHeaders();
  const response = await handleResponse(await fetch(url, { headers, method: "GET" }));
  const json: unknown = await response.json();
  return DashboardResponseSchema.parse(json);
}

export async function upsertGoal(goal: GoalConfig): Promise<GoalConfig> {
  const payload = GoalConfigSchema.parse(goal);
  if (isMockMode()) {
    return mockUpsertGoal(payload);
  }

  const headers = {
    ...(await authHeaders()),
    "Content-Type": "application/json",
  };
  const response = await handleResponse(
    await fetch(`${apiBaseUrl()}/goals`, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload),
    }),
  );
  const json: unknown = await response.json();
  return GoalConfigSchema.parse(json);
}

export async function deleteGoal(goalId: string): Promise<void> {
  if (isMockMode()) {
    mockDeleteGoal(goalId);
    return;
  }

  const headers = await authHeaders();
  await handleResponse(
    await fetch(`${apiBaseUrl()}/goals/${encodeURIComponent(goalId)}`, {
      method: "DELETE",
      headers,
    }),
  );
}