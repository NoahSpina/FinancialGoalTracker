"use client";

import { formatCents, parseDollarsToCents, type DigestGoal } from "@goal-tracker/shared";
import { useMemo, useState } from "react";

import { formatDayShift, runWhatIfSimulation } from "@/lib/simulate";

interface WhatIfPanelProps {
  goals: DigestGoal[];
  asOfDate: string;
}

const MONTHLY_MIN = parseDollarsToCents("-1000");
const MONTHLY_MAX = parseDollarsToCents("3000");
const ONE_TIME_MIN = parseDollarsToCents("-15000");
const ONE_TIME_MAX = parseDollarsToCents("25000");
const TARGET_ADJ_MIN = parseDollarsToCents("-50000");
const TARGET_ADJ_MAX = parseDollarsToCents("50000");

export function WhatIfPanel({ goals, asOfDate }: WhatIfPanelProps) {
  const [goalId, setGoalId] = useState(goals[0]?.goalId ?? "");
  const [monthlyAdj, setMonthlyAdj] = useState(0);
  const [oneTime, setOneTime] = useState(0);
  const [targetAdj, setTargetAdj] = useState(0);

  const selected = goals.find((g) => g.goalId === goalId) ?? goals[0];

  const result = useMemo(() => {
    if (selected === undefined) {
      return null;
    }
    return runWhatIfSimulation({
      currentCents: selected.currentCents,
      targetCents: selected.targetCents,
      dailyVelocityCents: selected.velocity90d.averageDailyCents,
      asOfDate,
      monthlyAdjustmentCents: monthlyAdj,
      oneTimeCents: oneTime,
      targetAdjustmentCents: targetAdj,
    });
  }, [selected, asOfDate, monthlyAdj, oneTime, targetAdj]);

  if (goals.length === 0 || selected === undefined) {
    return null;
  }

  function reset() {
    setMonthlyAdj(0);
    setOneTime(0);
    setTargetAdj(0);
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">What-if simulator</h2>
        <button
          type="button"
          onClick={reset}
          className="text-sm font-medium text-sky-700 hover:text-sky-900"
        >
          Reset
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Explore scenarios using the same projection math as the API — no duplicate formulas in the UI.
      </p>

      <label className="mt-4 block text-sm font-medium text-slate-700">
        Goal
        <select
          value={selected.goalId}
          onChange={(e) => setGoalId(e.target.value)}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          {goals.map((g) => (
            <option key={g.goalId} value={g.goalId}>
              {g.name}
            </option>
          ))}
        </select>
      </label>

      <SliderField
        label="Monthly savings adjustment"
        value={monthlyAdj}
        min={MONTHLY_MIN}
        max={MONTHLY_MAX}
        step={50_00}
        onChange={setMonthlyAdj}
      />
      <SliderField
        label="One-time purchase or windfall"
        value={oneTime}
        min={ONE_TIME_MIN}
        max={ONE_TIME_MAX}
        step={500_00}
        onChange={setOneTime}
      />
      <SliderField
        label="Target amount adjustment"
        value={targetAdj}
        min={TARGET_ADJ_MIN}
        max={TARGET_ADJ_MAX}
        step={1_000_00}
        onChange={setTargetAdj}
      />

      {result !== null && (
        <ComparisonGrid
          baseline={result.baseline.projectedDate}
          simulated={result.simulated.projectedDate}
          shift={formatDayShift(result.dayShift)}
          status={result.simulated.status}
          progressPct={result.progress.percentComplete}
        />
      )}
    </section>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (cents: number) => void;
}) {
  return (
    <label className="mt-4 block text-sm font-medium text-slate-700">
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="font-semibold text-slate-900">{formatCents(value)}</span>
      </span>
      <input
        type="range"
        className="mt-2 w-full accent-sky-600"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function ComparisonGrid({
  baseline,
  simulated,
  shift,
  status,
  progressPct,
}: {
  baseline: string | null;
  simulated: string | null;
  shift: string;
  status: string;
  progressPct: number;
}) {
  return (
    <div className="mt-5 grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
      <div>
        <p className="text-slate-500">Baseline projected date</p>
        <p className="font-semibold text-slate-900">{baseline ?? "Stalled / unknown"}</p>
      </div>
      <div>
        <p className="text-slate-500">Simulated projected date</p>
        <p className="font-semibold text-slate-900">{simulated ?? "Stalled / unknown"}</p>
      </div>
      <div>
        <p className="text-slate-500">Timing vs baseline</p>
        <p className="font-semibold text-slate-900">{shift}</p>
      </div>
      <div>
        <p className="text-slate-500">Simulated progress</p>
        <p className="font-semibold text-slate-900">
          {progressPct}% · {status.replace("_", " ")}
        </p>
      </div>
    </div>
  );
}