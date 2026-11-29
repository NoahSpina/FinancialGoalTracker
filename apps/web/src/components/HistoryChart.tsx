"use client";

import { formatCents, BucketEnum, type DailyBucketPoint } from "@goal-tracker/shared";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { BUCKET_LABELS } from "@/lib/format-ui";

const CHART_COLORS: Record<string, string> = {
  house: "#0ea5e9",
  travel: "#8b5cf6",
  emergency: "#f59e0b",
  checking: "#64748b",
  retirement: "#10b981",
};

interface HistoryChartProps {
  history: DailyBucketPoint[];
}

type ChartRow = Record<string, string | number>;

function buildChartRows(history: DailyBucketPoint[]): ChartRow[] {
  return history.map((point) => {
    const row: ChartRow = { date: point.date };
    for (const bucket of BucketEnum.options) {
      const total = point.buckets.find((b) => b.bucket === bucket)?.totalCents ?? 0;
      row[bucket] = total;
    }
    return row;
  });
}

function formatYAxis(value: number): string {
  if (Math.abs(value) >= 1_000_000_00) {
    return `$${(value / 1_000_000_00).toFixed(1)}M`;
  }
  if (Math.abs(value) >= 1_000_00) {
    return `$${Math.round(value / 1_000_00)}k`;
  }
  return formatCents(value);
}

export function HistoryChart({ history }: HistoryChartProps) {
  const [mode, setMode] = useState<"stacked" | "lines">("stacked");
  const data = useMemo(() => buildChartRows(history), [history]);

  if (history.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
        <p className="font-medium text-slate-800">No balance history yet</p>
        <p className="mt-2 max-w-md mx-auto">
          Daily bucket balances will appear here after the first <code className="text-xs">sync-balances</code> run
          completes in AWS.
        </p>
      </div>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Bucket history</h2>
        <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode("stacked")}
            className={`rounded-md px-2.5 py-1 ${mode === "stacked" ? "bg-slate-900 text-white" : "text-slate-600"}`}
          >
            Stacked
          </button>
          <button
            type="button"
            onClick={() => setMode("lines")}
            className={`rounded-md px-2.5 py-1 ${mode === "lines" ? "bg-slate-900 text-white" : "text-slate-600"}`}
          >
            Lines
          </button>
        </div>
      </div>
      <div className="h-72 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          {mode === "stacked" ? (
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis tickFormatter={formatYAxis} tick={{ fontSize: 10 }} width={56} />
              <Tooltip
                formatter={(value: number, name: string) => [formatCents(value), BUCKET_LABELS[name] ?? name]}
                labelFormatter={(label) => `Date: ${label}`}
              />
              <Legend formatter={(value) => BUCKET_LABELS[value] ?? value} />
              {BucketEnum.options.map((bucket) => (
                <Area
                  key={bucket}
                  type="monotone"
                  dataKey={bucket}
                  stackId="buckets"
                  stroke={CHART_COLORS[bucket]}
                  fill={CHART_COLORS[bucket]}
                  fillOpacity={0.35}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis tickFormatter={formatYAxis} tick={{ fontSize: 10 }} width={56} />
              <Tooltip
                formatter={(value: number, name: string) => [formatCents(value), BUCKET_LABELS[name] ?? name]}
              />
              <Legend formatter={(value) => BUCKET_LABELS[value] ?? value} />
              {BucketEnum.options.map((bucket) => (
                <Line
                  key={bucket}
                  type="monotone"
                  dataKey={bucket}
                  stroke={CHART_COLORS[bucket]}
                  dot={false}
                  strokeWidth={2}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
    </section>
  );
}