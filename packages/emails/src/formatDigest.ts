import { formatCents, type PeriodDelta, type WeeklyDigestData } from "@goal-tracker/shared";

export function formatDeltaLabel(delta: PeriodDelta): string {
  if (delta.deltaCents === null) {
    return "Building history";
  }
  const dollars = formatCents(delta.deltaCents);
  if (delta.deltaPercent === null) {
    return dollars;
  }
  const sign = delta.deltaCents >= 0 ? "+" : "";
  const pct = Math.round(delta.deltaPercent * 10) / 10;
  return `${sign}${dollars} (${sign}${pct}%)`;
}

export function formatSubject(data: WeeklyDigestData): string {
  const primary = data.goals[0];
  if (primary === undefined) {
    return `Weekly Goal Update — ${data.asOfDate}`;
  }
  let subject = `Weekly Goal Update — ${primary.name} ${primary.percentComplete}%`;
  const delta = data.delta7d.deltaCents;
  if (delta !== null) {
    const sign = delta >= 0 ? "+" : "";
    subject += ` (${sign}${formatCents(delta)})`;
  }
  return subject;
}

export function formatPreheader(data: WeeklyDigestData): string {
  const primary = data.goals[0];
  if (primary === undefined) {
    return `Balances as of ${data.asOfDate}`;
  }
  const delta = primary.delta7d.deltaCents;
  if (delta === null) {
    return `${primary.name} at ${primary.percentComplete}%`;
  }
  const sign = delta >= 0 ? "+" : "";
  return `${primary.name} at ${primary.percentComplete}% (${sign}${formatCents(delta)} this week)`;
}

export function projectionBadgeLabel(status: "complete" | "on_track" | "stalled"): string {
  switch (status) {
    case "complete":
      return "Complete";
    case "on_track":
      return "On track";
    case "stalled":
      return "Stalled";
  }
}

export function projectionBadgeColors(status: "complete" | "on_track" | "stalled"): {
  background: string;
  color: string;
} {
  switch (status) {
    case "complete":
      return { background: "#dcfce7", color: "#166534" };
    case "on_track":
      return { background: "#dbeafe", color: "#1e40af" };
    case "stalled":
      return { background: "#f3f4f6", color: "#4b5563" };
  }
}