import { formatCents, type PeriodDelta, type ProjectionStatus } from "@goal-tracker/shared";

export function deltaTone(delta: PeriodDelta): string {
  if (delta.deltaCents === null || delta.deltaCents === 0) {
    return "text-slate-500";
  }
  return delta.deltaCents > 0 ? "text-emerald-600" : "text-amber-600";
}

export function formatDeltaLabel(delta: PeriodDelta): string {
  if (delta.deltaCents === null) {
    return "Building history";
  }
  const signed = delta.deltaCents >= 0 ? "+" : "";
  const cents = `${signed}${formatCents(delta.deltaCents)}`;
  if (delta.deltaPercent === null) {
    return cents;
  }
  const pct = delta.deltaPercent >= 0 ? `+${delta.deltaPercent.toFixed(1)}` : delta.deltaPercent.toFixed(1);
  return `${cents} (${pct}%)`;
}

export function projectionBadgeClass(status: ProjectionStatus): string {
  switch (status) {
    case "complete":
      return "bg-emerald-100 text-emerald-800";
    case "on_track":
      return "bg-sky-100 text-sky-800";
    case "stalled":
      return "bg-amber-100 text-amber-900";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function projectionLabel(status: ProjectionStatus): string {
  switch (status) {
    case "complete":
      return "Complete";
    case "on_track":
      return "On track";
    case "stalled":
      return "Stalled";
    default:
      return status;
  }
}

export const BUCKET_LABELS: Record<string, string> = {
  house: "House",
  travel: "Travel",
  emergency: "Emergency",
  checking: "Checking",
  retirement: "Retirement",
};

export const RANGE_OPTIONS = [
  { label: "30D", days: 30 },
  { label: "90D", days: 90 },
  { label: "180D", days: 180 },
  { label: "1Y", days: 365 },
] as const;