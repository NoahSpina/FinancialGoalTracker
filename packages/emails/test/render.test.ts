import { describe, expect, it } from "vitest";

import { renderWeeklyDigest } from "../src/index.js";
import {
  missingDepositDigest,
  normalProgressDigest,
  sparseHistoryDigest,
} from "../emails/fixtures.js";

describe("renderWeeklyDigest", () => {
  it("produces non-empty subject, html, and text", async () => {
    const result = await renderWeeklyDigest(normalProgressDigest, {
      dashboardUrl: "https://d.example.invalid",
    });
    expect(result.subject.length).toBeGreaterThan(0);
    expect(result.html.length).toBeGreaterThan(100);
    expect(result.text.length).toBeGreaterThan(50);
    expect(result.subject).toContain("House Fund");
    expect(result.subject).toContain("42.5%");
  });

  it("renders formatted dollar totals and progress bar percentage", async () => {
    const result = await renderWeeklyDigest(normalProgressDigest);
    expect(result.html).toContain("$42,500.00");
    expect(result.html).toContain("42.5%");
    expect(result.text).toContain("$42,500.00");
  });

  it("includes missing-deposit callout when alerts exist", async () => {
    const result = await renderWeeklyDigest(missingDepositDigest);
    expect(result.html).toContain("Missing deposit");
    expect(result.html).toContain("Joint Checking");
    expect(result.html).toContain("$2,500.00");
  });

  it("omits the alert section when alerts are empty", async () => {
    const result = await renderWeeklyDigest(normalProgressDigest);
    expect(result.html).not.toContain("Missing deposit alerts");
  });

  it("handles null deltas and stalled or complete states without NaN or undefined", async () => {
    const sparse = await renderWeeklyDigest(sparseHistoryDigest);
    expect(sparse.html).toContain("Building history");
    expect(sparse.html).not.toMatch(/\bNaN\b/);
    expect(sparse.html).not.toContain("undefined");
    expect(sparse.text).not.toMatch(/\bNaN\b/);

    const stalled = await renderWeeklyDigest(normalProgressDigest);
    expect(stalled.html).toContain("Stalled");

    const complete: typeof normalProgressDigest = {
      ...normalProgressDigest,
      goals: [
        {
          ...normalProgressDigest.goals[0]!,
          currentCents: 10_000_000,
          percentComplete: 100,
          remainingCents: 0,
          isComplete: true,
          projectionStatus: "complete",
          projectedCompletionDate: "2026-11-28",
          daysRemaining: 0,
        },
      ],
    };
    const done = await renderWeeklyDigest(complete);
    expect(done.html).toContain("Complete");
    expect(done.html).not.toContain("undefined");
  });

  it("omits the dashboard CTA when dashboardUrl is unset", async () => {
    const result = await renderWeeklyDigest(normalProgressDigest);
    expect(result.html).not.toContain("Open Dashboard");
  });

  it("includes the dashboard CTA when dashboardUrl is set", async () => {
    const result = await renderWeeklyDigest(normalProgressDigest, {
      dashboardUrl: "https://d.example.invalid",
    });
    expect(result.html).toContain("Open Dashboard");
    expect(result.html).toContain("https://d.example.invalid");
  });
});