"use client";

import { formatCents, type DigestGoal } from "@goal-tracker/shared";

import {
  BUCKET_LABELS,
  deltaTone,
  formatDeltaLabel,
  projectionBadgeClass,
  projectionLabel,
} from "@/lib/format-ui";

interface GoalGridProps {
  goals: DigestGoal[];
  onEdit: (goal: DigestGoal) => void;
  onDelete: (goal: DigestGoal) => void;
  onAdd: () => void;
}

export function GoalGrid({ goals, onEdit, onDelete, onAdd }: GoalGridProps) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Goals</h2>
        <button
          type="button"
          onClick={onAdd}
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          + Add goal
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {goals.map((goal) => (
          <article
            key={goal.goalId}
            className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">{goal.name}</h3>
                <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {BUCKET_LABELS[goal.bucket] ?? goal.bucket}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${projectionBadgeClass(goal.projectionStatus)}`}
              >
                {projectionLabel(goal.projectionStatus)}
              </span>
            </div>

            <p className="mt-3 text-sm text-slate-600">
              {formatCents(goal.currentCents)}
              <span className="text-slate-400"> / </span>
              {formatCents(goal.targetCents)}
            </p>

            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{ width: `${Math.min(100, goal.percentComplete)}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-slate-500">{goal.percentComplete}% funded</p>

            <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 text-xs text-slate-600">
              <div>
                <dt className="text-slate-500">90d velocity</dt>
                <dd className="font-medium text-slate-800">
                  {formatCents(Math.round(goal.velocity90d.monthlyCents))}/mo
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">7d change</dt>
                <dd className={`font-medium ${deltaTone(goal.delta7d)}`}>
                  {formatDeltaLabel(goal.delta7d)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">30d change</dt>
                <dd className={`font-medium ${deltaTone(goal.delta30d)}`}>
                  {formatDeltaLabel(goal.delta30d)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Projected</dt>
                <dd className="font-medium text-slate-800">
                  {goal.projectedCompletionDate ?? "—"} vs {goal.targetDate}
                </dd>
              </div>
            </dl>

            <div className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => onEdit(goal)}
                className="flex-1 rounded-lg border border-slate-300 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => onDelete(goal)}
                className="flex-1 rounded-lg border border-red-200 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}