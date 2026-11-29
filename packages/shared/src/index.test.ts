import { describe, expect, it } from "vitest";

import {
  BucketEnum,
  DashboardResponseSchema,
  accountMappingKey,
  calculateGoalProgress,
  formatCents,
  parseDollarsToCents,
  toNYDateString,
} from "./index";

describe("public API", () => {
  it("re-exports the phase 1 surface", () => {
    expect(parseDollarsToCents("19.99")).toBe(1999);
    expect(formatCents(1999)).toBe("$19.99");
    expect(toNYDateString(0)).toBe("1969-12-31");
    expect(accountMappingKey("act").PK).toBe("CONFIG#ACCOUNTS");
    expect(calculateGoalProgress(1, 2).percentComplete).toBe(50);
    expect(BucketEnum.parse("travel")).toBe("travel");
    expect(DashboardResponseSchema).toBeTypeOf("object");
  });
});
