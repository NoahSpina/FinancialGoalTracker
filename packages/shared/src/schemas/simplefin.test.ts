import { describe, expect, it } from "vitest";

import { SimpleFinAccountsResponseSchema } from "./simplefin";

const transaction = {
  id: "12394832938403",
  posted: 793090572,
  amount: "-33293.43",
  description: "Uncle Frank's Bait Shop",
};

describe("SimpleFinAccountsResponseSchema", () => {
  it("parses the original account shape with errors and org", () => {
    const parsed = SimpleFinAccountsResponseSchema.parse({
      errors: [],
      accounts: [
        {
          id: "2930002",
          org: {
            domain: "mybank.com",
            "sfin-url": "https://sfin.mybank.com",
            name: "My Bank",
          },
          name: "Savings",
          currency: "USD",
          balance: "100.23",
          "available-balance": "75.23",
          "balance-date": 978366153,
          transactions: [transaction],
        },
      ],
    });

    expect(parsed.errors).toEqual([]);
    expect(parsed.accounts[0]?.org?.name).toBe("My Bank");
    expect(parsed.accounts[0]?.balance).toBe("100.23");
    expect(parsed.accounts[0]?.["available-balance"]).toBe("75.23");
    expect(parsed.accounts[0]?.transactions?.[0]?.amount).toBe("-33293.43");
  });

  it("parses a current Bridge payload with errlist and conn_id", () => {
    const parsed = SimpleFinAccountsResponseSchema.parse({
      errlist: [],
      connections: [
        {
          conn_id: "10829309823094234",
          name: "My Bank - Jeff",
          org_id: "INST-982394823948230-2340923094",
          org_name: "My Bank",
          org_url: "https://mybank.com",
          sfin_url: "https://sfin.mybank.com",
        },
      ],
      accounts: [
        {
          id: "2930002",
          name: "Savings",
          conn_id: "10829309823094234",
          currency: "USD",
          balance: "100.23",
          "balance-date": 978366153,
          transactions: [],
        },
      ],
    });

    expect(parsed.accounts[0]?.conn_id).toBe("10829309823094234");
    expect(parsed.accounts[0]?.["available-balance"]).toBeUndefined();
    expect(parsed.connections?.[0]?.sfin_url).toBe("https://sfin.mybank.com");
  });

  it("parses structured account errors", () => {
    const parsed = SimpleFinAccountsResponseSchema.parse({
      errlist: [
        {
          code: "act.failed",
          msg: "Failed to get all transactions. Try again later.",
          account_id: "ACT-1",
        },
      ],
      accounts: [],
    });

    expect(parsed.errlist?.[0]?.code).toBe("act.failed");
    expect(parsed.accounts).toEqual([]);
  });

  it("rejects an account that has neither org nor conn_id", () => {
    const result = SimpleFinAccountsResponseSchema.safeParse({
      errors: [],
      accounts: [
        {
          id: "2930002",
          name: "Savings",
          currency: "USD",
          balance: "100.23",
          "balance-date": 978366153,
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it("rejects malformed balances, error lists, and missing accounts", () => {
    expect(
      SimpleFinAccountsResponseSchema.safeParse({
        errors: [],
        accounts: [
          {
            id: "1",
            org: { name: "Bank" },
            name: "Checking",
            currency: "USD",
            balance: "abc",
            "balance-date": 1,
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      SimpleFinAccountsResponseSchema.safeParse({
        errors: [12],
        accounts: [],
      }).success,
    ).toBe(false);

    expect(SimpleFinAccountsResponseSchema.safeParse({ errors: [] }).success).toBe(false);
  });
});
