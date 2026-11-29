import { DashboardResponseSchema, GoalConfigSchema } from "@goal-tracker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getIdToken, signOut } = vi.hoisted(() => ({
  getIdToken: vi.fn<() => Promise<string | null>>(),
  signOut: vi.fn<() => void>(),
}));

vi.mock("../src/lib/auth", () => ({
  getIdToken,
  signOut,
}));

describe("api client", () => {
  const validGoal = {
    goalId: "house",
    name: "House",
    bucket: "house" as const,
    targetCents: 100_00,
    targetDate: "2027-01-01",
  };

  const dashboardPayload = {
    asOfDate: "2026-01-01",
    totals: [{ bucket: "house" as const, totalCents: 50_00 }],
    combinedTotalCents: 50_00,
    delta7d: { deltaCents: null, deltaPercent: null },
    delta30d: { deltaCents: null, deltaPercent: null },
    velocity90d: {
      windowDays: 90 as const,
      elapsedDays: 10,
      netCents: 5_00,
      averageDailyCents: 0.5,
      monthlyCents: 15.21875,
    },
    goals: [],
    missingDepositAlerts: [],
    history: [],
    syncStatus: {
      lastSyncedAt: null,
      lastSyncDate: "2026-01-01",
      ok: true,
      accountsSynced: 1,
      accountsExpected: 1,
      errors: [],
    },
  };

  beforeEach(() => {
    vi.resetModules();
    getIdToken.mockReset();
    signOut.mockReset();
    getIdToken.mockResolvedValue("test-jwt");
    process.env.NEXT_PUBLIC_USE_MOCK_DATA = "false";
    process.env.NEXT_PUBLIC_API_URL = "https://api.example.com";
    process.env.NEXT_PUBLIC_USER_POOL_ID = "pool";
    process.env.NEXT_PUBLIC_USER_POOL_CLIENT_ID = "client";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_USE_MOCK_DATA;
    delete process.env.NEXT_PUBLIC_API_URL;
  });

  it("validates dashboard JSON and sends Authorization header", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ Authorization: "Bearer test-jwt" });
      return new Response(JSON.stringify(dashboardPayload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { fetchDashboard } = await import("../src/lib/api");
    const data = await fetchDashboard(90);
    expect(DashboardResponseSchema.parse(data)).toBeDefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/dashboard?days=90",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("rejects invalid dashboard payloads from the API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ bad: true }), { status: 200 })),
    );
    const { fetchDashboard } = await import("../src/lib/api");
    await expect(fetchDashboard(30)).rejects.toThrow();
  });

  it("signs out and throws on 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })),
    );
    const { fetchDashboard, SessionExpiredError } = await import("../src/lib/api");
    await expect(fetchDashboard(90)).rejects.toBeInstanceOf(SessionExpiredError);
    expect(signOut).toHaveBeenCalled();
  });

  it("parses API validation errors on goal upsert", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        expect(init?.headers).toMatchObject({
          Authorization: "Bearer test-jwt",
          "Content-Type": "application/json",
        });
        return new Response(
          JSON.stringify({
            error: "Invalid goal",
            issues: [{ path: "name", message: "Required" }],
          }),
          { status: 400 },
        );
      }),
    );
    const { upsertGoal, ApiRequestError } = await import("../src/lib/api");
    await expect(upsertGoal(validGoal)).rejects.toBeInstanceOf(ApiRequestError);
  });

  it("sends Bearer token on delete", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ deleted: true, goalId: "house" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { deleteGoal } = await import("../src/lib/api");
    await deleteGoal("house");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/goals/house",
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({ Authorization: "Bearer test-jwt" }),
      }),
    );
  });

  it("validates upsert response with GoalConfigSchema", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(validGoal), { status: 200 })),
    );
    const { upsertGoal } = await import("../src/lib/api");
    const saved = await upsertGoal(validGoal);
    expect(GoalConfigSchema.parse(saved)).toEqual(validGoal);
  });
});