import { describe, expect, it } from "vitest";

import { MoneyParseError, formatCents, parseDollarsToCents } from "./money";

describe("parseDollarsToCents", () => {
  it.each([
    ["19.99", 1999],
    ["0.10", 10],
    ["0.1", 10],
    ["-100.05", -10005],
    ["1000", 100_000],
    ["  42.5 ", 4250],
    ["+19.99", 1999],
    ["-0.10", -10],
    ["007.50", 750],
    ["0", 0],
    ["-0.00", 0],
    ["19.9", 1990],
  ] as const)("parses %j as %i cents", (input, expected) => {
    expect(parseDollarsToCents(input)).toBe(expected);
  });

  it.each([
    [19.99, 1999],
    [0.1, 10],
    [0.29, 29],
    [0.1 + 0.2, 30],
    [-42.1, -4210],
    [-100.05, -10005],
    [1000, 100_000],
    [1.005, 101],
    [0.005, 1],
    [-0.005, -1],
  ] as const)("parses number %s without floating-point scaling", (input, expected) => {
    expect(parseDollarsToCents(input)).toBe(expected);
  });

  it.each(["", "   ", "abc", "12.345", "1.2.3", "12.", ".5", "$19.99", "1,000.00", "1e2", "--1", "+", "1.005"])(
    "rejects malformed string %j",
    (input) => {
      expect(() => parseDollarsToCents(input)).toThrow(MoneyParseError);
    },
  );

  it("rejects non-finite numbers and unsafe magnitudes", () => {
    expect(() => parseDollarsToCents(Number.NaN)).toThrow(MoneyParseError);
    expect(() => parseDollarsToCents(Number.POSITIVE_INFINITY)).toThrow(MoneyParseError);
    expect(() => parseDollarsToCents(1e16)).toThrow(MoneyParseError);
  });
});

describe("formatCents", () => {
  it.each([
    [1_234_567, "$12,345.67"],
    [1999, "$19.99"],
    [0, "$0.00"],
    [5, "$0.05"],
    [99, "$0.99"],
    [100, "$1.00"],
    [100_000, "$1,000.00"],
    [-10_005, "-$100.05"],
    [-1, "-$0.01"],
  ] as const)("formats %i as %j", (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });

  it("rejects non-integer cents", () => {
    expect(() => formatCents(1.5)).toThrow(MoneyParseError);
    expect(() => formatCents(Number.NaN)).toThrow(MoneyParseError);
  });
});
