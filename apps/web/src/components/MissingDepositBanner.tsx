"use client";

import { formatCents, type MissingDepositAlert } from "@goal-tracker/shared";

interface MissingDepositBannerProps {
  alerts: MissingDepositAlert[];
}

export function MissingDepositBanner({ alerts }: MissingDepositBannerProps) {
  if (alerts.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950">
      <p className="text-sm font-semibold">Missing deposit alerts</p>
      <ul className="mt-2 space-y-1 text-sm">
        {alerts.map((alert) => (
          <li key={alert.accountId}>
            <span className="font-medium">{alert.displayName}</span>
            {" — expected "}
            <span className="font-medium">{formatCents(alert.expectedAmountCents)}</span>
            {" by "}
            {alert.expectedDate}
          </li>
        ))}
      </ul>
    </div>
  );
}