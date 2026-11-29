import { describe, expect, it, vi } from "vitest";

import { createLogger } from "../src/logger.js";
import { redactText, registerSecret } from "../src/redact.js";
import { buildAccountsRequest, fetchPartnerAccounts } from "../src/simplefin.js";

describe("buildAccountsRequest", () => {
  it("strips embedded credentials and sends Basic auth", () => {
    const accessUrl = "https://user%40mail:pa%24ss@bridge.example.invalid/simplefin";
    const request = buildAccountsRequest(accessUrl);

    expect(request.url).not.toContain("user");
    expect(request.url).not.toContain("pa%24ss");
    expect(request.url).toContain("/simplefin/accounts");
    expect(request.url).toContain("balances-only=1");

    const expected = Buffer.from("user@mail:pa$ss", "utf8").toString("base64");
    expect(request.authorization).toBe(`Basic ${expected}`);
  });
});

describe("fetchPartnerAccounts", () => {
  it("never logs access URLs, passwords, or Basic auth tokens", async () => {
    const accessUrl = "https://sensitive-user:top-secret@bridge.example.invalid";
    const logger = createLogger();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    registerSecret(accessUrl);
    registerSecret("top-secret");

    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        errors: ["Token top-secret leaked in upstream message"],
        accounts: [
          {
            id: "1",
            org: { name: "Bank" },
            name: "Checking",
            currency: "USD",
            balance: "1.00",
            "balance-date": 1,
          },
        ],
      }),
    })) as unknown as typeof fetch;

    await fetchPartnerAccounts("partner_a", accessUrl, fetchFn, logger);

    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls]
      .map((call) => String(call[0]))
      .join("\n");
    expect(logged).not.toContain("top-secret");
    expect(logged).not.toContain("sensitive-user");
    expect(logged).not.toContain("Basic ");
    expect(redactText("leak top-secret Basic abc123")).not.toContain("top-secret");

    logSpy.mockRestore();
    warnSpy.mockRestore();
  });
});