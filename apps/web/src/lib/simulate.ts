import {
  AVERAGE_DAYS_PER_MONTH,
  calculateGoalProgress,
  diffIsoDays,
  projectCompletionDate,
  type CompletionProjection,
  type GoalProgress,
} from "@goal-tracker/shared";

export interface SimulationInput {
  currentCents: number;
  targetCents: number;
  dailyVelocityCents: number;
  asOfDate: string;
  monthlyAdjustmentCents: number;
  oneTimeCents: number;
  targetAdjustmentCents: number;
}

export interface SimulationResult {
  baseline: CompletionProjection;
  simulated: CompletionProjection;
  progress: GoalProgress;
  /** Positive means simulated date is earlier than baseline (finish sooner). */
  dayShift: number | null;
}

export function runWhatIfSimulation(input: SimulationInput): SimulationResult {
  const baseline = projectCompletionDate(
    input.currentCents,
    input.targetCents,
    input.dailyVelocityCents,
    input.asOfDate,
  );

  const simulatedDaily =
    input.dailyVelocityCents + input.monthlyAdjustmentCents / AVERAGE_DAYS_PER_MONTH;
  const simulatedCurrent = input.currentCents + input.oneTimeCents;
  const simulatedTarget = input.targetCents + input.targetAdjustmentCents;

  const simulated = projectCompletionDate(
    simulatedCurrent,
    simulatedTarget,
    simulatedDaily,
    input.asOfDate,
  );
  const progress = calculateGoalProgress(simulatedCurrent, simulatedTarget);

  let dayShift: number | null = null;
  if (baseline.projectedDate !== null && simulated.projectedDate !== null) {
    // Positive when the simulated finish is earlier on the calendar.
    dayShift = diffIsoDays(simulated.projectedDate, baseline.projectedDate);
  }

  return { baseline, simulated, progress, dayShift };
}

export function formatDayShift(dayShift: number | null): string {
  if (dayShift === null) {
    return "—";
  }
  if (dayShift === 0) {
    return "No change";
  }
  const abs = Math.abs(dayShift);
  const weeks = Math.round((abs / 7) * 10) / 10;
  const months = Math.round((abs / 30.4375) * 10) / 10;
  const earlier = dayShift > 0;
  return earlier
    ? `${weeks} weeks (${months} mo) earlier`
    : `${weeks} weeks (${months} mo) later`;
}