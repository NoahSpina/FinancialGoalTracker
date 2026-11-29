import { GoalConfigSchema } from "@goal-tracker/shared";
import { describe, expect, it } from "vitest";

import { goalConfigFromForm, slugFromGoalName } from "../src/lib/goal-form";

describe("slugFromGoalName", () => {
  it("slugifies a friendly name", () => {
    expect(slugFromGoalName("House Fund")).toBe("house-fund");
  });

  it("removes hash characters", () => {
    expect(slugFromGoalName("a#b")).toBe("a-b");
    expect(slugFromGoalName("a#b")).not.toContain("#");
  });
});

describe("goalConfigFromForm", () => {
  it("parses dollar strings to integer cents", () => {
    const parsed = goalConfigFromForm(
      {
        name: "Test",
        bucket: "house",
        targetDollars: "19.99",
        targetDate: "2027-01-01",
        notes: "",
      },
      "test-goal",
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.targetCents).toBe(1999);
    }
  });

  it("rejects empty name and invalid date via GoalConfigSchema", () => {
    const emptyName = goalConfigFromForm(
      {
        name: "",
        bucket: "house",
        targetDollars: "100",
        targetDate: "2027-01-01",
        notes: "",
      },
      "x",
    );
    expect(emptyName.success).toBe(false);

    const badDate = GoalConfigSchema.safeParse({
      goalId: "x",
      name: "Valid",
      bucket: "house",
      targetCents: 100_00,
      targetDate: "not-a-date",
    });
    expect(badDate.success).toBe(false);
  });
});