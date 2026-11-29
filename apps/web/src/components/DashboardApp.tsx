"use client";

import { formatCents, type DashboardResponse, type DigestGoal, type GoalConfig } from "@goal-tracker/shared";
import { useCallback, useEffect, useState } from "react";

import { deleteGoal, fetchDashboard, SessionExpiredError, upsertGoal } from "@/lib/api";
import { getCurrentSession, signOut } from "@/lib/auth";
import { isMockMode } from "@/lib/env";
import { deltaTone, formatDeltaLabel, RANGE_OPTIONS } from "@/lib/format-ui";
import {
  isMockMissingDepositAlertEnabled,
  toggleMockMissingDepositAlert,
} from "@/lib/mock-data";

import { GoalGrid } from "./GoalGrid";
import { GoalModal } from "./GoalModal";
import { HistoryChart } from "./HistoryChart";
import { LoginForm } from "./LoginForm";
import { MissingDepositBanner } from "./MissingDepositBanner";
import { WhatIfPanel } from "./WhatIfPanel";

export function DashboardApp() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | undefined>(undefined);
  const [days, setDays] = useState(90);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DigestGoal | null>(null);
  const [mockAlertOn, setMockAlertOn] = useState(isMockMissingDepositAlertEnabled());

  const loadDashboard = useCallback(async (historyDays: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDashboard(historyDays);
      setDashboard(data);
    } catch (err) {
      if (err instanceof SessionExpiredError) {
        setAuthed(false);
        setSessionMessage(err.message);
        setDashboard(null);
      } else {
        setError(err instanceof Error ? err.message : "Could not load dashboard");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function boot() {
      if (isMockMode()) {
        setAuthed(true);
        await loadDashboard(days);
        return;
      }
      const session = await getCurrentSession();
      if (session !== null) {
        setAuthed(true);
        await loadDashboard(days);
      } else {
        setAuthed(false);
      }
    }
    void boot();
  }, [days, loadDashboard]);

  async function handleSignedIn() {
    setSessionMessage(undefined);
    setAuthed(true);
    await loadDashboard(days);
  }

  function handleSignOut() {
    signOut();
    setAuthed(false);
    setDashboard(null);
  }

  async function handleRefresh() {
    await loadDashboard(days);
  }

  async function handleSaveGoal(goal: GoalConfig) {
    await upsertGoal(goal);
    await loadDashboard(days);
  }

  async function handleDeleteGoal(goal: DigestGoal) {
    const ok = window.confirm(`Delete goal "${goal.name}"? This cannot be undone.`);
    if (!ok) {
      return;
    }
    await deleteGoal(goal.goalId);
    await loadDashboard(days);
  }

  function handleMockAlertToggle() {
    const next = !mockAlertOn;
    toggleMockMissingDepositAlert(next);
    setMockAlertOn(next);
    void loadDashboard(days);
  }

  if (authed === null) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading…
      </div>
    );
  }

  if (!authed) {
    return <LoginForm sessionExpiredMessage={sessionMessage} onSignedIn={() => void handleSignedIn()} />;
  }

  return (
    <Box className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <Box>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-slate-900">Household dashboard</h1>
            {isMockMode() && (
              <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-medium text-violet-800">
                Mock Data Mode
              </span>
            )}
          </div>
          {dashboard !== null && (
            <p className="mt-1 text-sm text-slate-600">
              As of {dashboard.asOfDate}
              {dashboard.syncStatus.lastSyncDate !== null && (
                <> · last sync {dashboard.syncStatus.lastSyncDate}</>
              )}
            </p>
          )}
        </Box>
        <Box className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setDays(opt.days)}
                className={`rounded-md px-2.5 py-1.5 ${days === opt.days ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </Box>
      </header>

      {error !== null && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {dashboard !== null && (
        <Box className="mt-6 space-y-6">
          <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile label="Household total" value={formatCents(dashboard.combinedTotalCents)} large />
            <SummaryTile
              label="7-day change"
              value={formatDeltaLabel(dashboard.delta7d)}
              className={deltaTone(dashboard.delta7d)}
            />
            <SummaryTile
              label="30-day change"
              value={formatDeltaLabel(dashboard.delta30d)}
              className={deltaTone(dashboard.delta30d)}
            />
            <SummaryTile
              label="90-day velocity"
              value={`${formatCents(Math.round(dashboard.velocity90d.monthlyCents))}/mo`}
            />
          </section>

          {isMockMode() && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={mockAlertOn}
                onChange={handleMockAlertToggle}
                className="rounded border-slate-300"
              />
              Show sample missing-deposit alert
            </label>
          )}

          <MissingDepositBanner alerts={dashboard.missingDepositAlerts} />
          <GoalGrid
            goals={dashboard.goals}
            onAdd={() => {
              setEditing(null);
              setModalOpen(true);
            }}
            onEdit={(goal) => {
              setEditing(goal);
              setModalOpen(true);
            }}
            onDelete={(goal) => void handleDeleteGoal(goal)}
          />
          <HistoryChart history={dashboard.history} />
          <WhatIfPanel goals={dashboard.goals} asOfDate={dashboard.asOfDate} />
        </Box>
      )}

      {loading && dashboard === null && (
        <p className="mt-8 text-center text-sm text-slate-500">Loading dashboard…</p>
      )}

      <GoalModal
        open={modalOpen}
        editing={editing}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveGoal}
      />
    </Box>
  );
}

function SummaryTile({
  label,
  value,
  large,
  className,
}: {
  label: string;
  value: string;
  large?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <Box>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 font-semibold text-slate-900 ${large === true ? "text-2xl" : "text-lg"} ${className ?? ""}`}>
        {value}
      </p>
    </Box>
  );
}

function Box({ children, className }: { children: React.ReactNode; className?: string | undefined }) {
  return <div className={className}>{children}</div>;
}