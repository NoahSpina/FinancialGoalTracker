import { parseDollarsToCents } from "@goal-tracker/shared";
import { describe, expect, it } from "vitest";

import { runWhatIfSimulation } from "../src/lib/simulate";

const AS_OF = "2026-01-15";

describe("runWhatIfSimulation", () => {
  it("finishes earlier when monthly savings increase", () => {
    const base = runWhatIfSimulation({
      currentCents: 50_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 5_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    const boosted = runWhatIfSimulation({
      currentCents: 50_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 5_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: parseDollarsToCents("2000"),
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    expect(boosted.simulated.projectedDate).not.toBe(base.baseline.projectedDate);
    expect(boosted.dayShift).not.toBeNull();
    expect(boosted.dayShift).toBeGreaterThan(0);
    expect(boosted.simulated.status).toBe("on_track");
  });

  it("finishes later or stalls after a large one-time expense", () => {
    const baseline = runWhatIfSimulation({
      currentCents: 80_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 2_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    const trip = runWhatIfSimulation({
      currentCents: 80_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 2_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: parseDollarsToCents("-15000"),
      targetAdjustmentCents: 0,
    });
    expect(trip.simulated.projectedDate).not.toBe(baseline.simulated.projectedDate);
    if (trip.dayShift !== null && baseline.simulated.projectedDate !== null && trip.simulated.projectedDate !== null) {
      expect(trip.dayShift).toBeLessThan(0);
    }
  });

  it("recovers stalled to on_track with positive monthly adjustment", () => {
    const stalled = runWhatIfSimulation({
      currentCents: 20_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 0,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    expect(stalled.baseline.status).toBe("stalled");

    const recovered = runWhatIfSimulation({
      currentCents: 20_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 0,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: parseDollarsToCents("1500"),
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    expect(recovered.simulated.status).toBe("on_track");
    expect(recovered.simulated.projectedDate).not.toBeNull();
  });

  it("stays complete when already funded, including after a windfall", () => {
    const complete = runWhatIfSimulation({
      currentCents: 120_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 1_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: 0,
      targetAdjustmentCents: 0,
    });
    expect(complete.baseline.status).toBe("complete");

    const windfall = runWhatIfSimulation({
      currentCents: 120_000_00,
      targetCents: 100_000_00,
      dailyVelocityCents: 1_000,
      asOfDate: AS_OF,
      monthlyAdjustmentCents: 0,
      oneTimeCents: parseDollarsToCents("25000"),
      targetAdjustmentCents: 0,
    });
    expect(windfall.simulated.status).toBe("complete");
    expect(windfall.progress.isComplete).toBe(true);
  });
});