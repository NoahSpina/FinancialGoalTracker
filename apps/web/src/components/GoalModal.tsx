"use client";

import { BucketEnum, type DigestGoal, type GoalConfig } from "@goal-tracker/shared";
import { useEffect, useState } from "react";

import { BUCKET_LABELS } from "@/lib/format-ui";
import {
  dollarsStringFromCents,
  goalConfigFromForm,
  slugFromGoalName,
  type GoalFormFields,
} from "@/lib/goal-form";

interface GoalModalProps {
  open: boolean;
  editing: DigestGoal | null;
  onClose: () => void;
  onSave: (goal: GoalConfig) => Promise<void>;
}

const defaultFields = (): GoalFormFields => ({
  name: "",
  bucket: "house",
  targetDollars: "",
  targetDate: "",
  notes: "",
});

export function GoalModal({ open, editing, onClose, onSave }: GoalModalProps) {
  const [fields, setFields] = useState<GoalFormFields>(defaultFields());
  const [goalId, setGoalId] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (editing !== null) {
      setGoalId(editing.goalId);
      setFields({
        name: editing.name,
        bucket: editing.bucket,
        targetDollars: dollarsStringFromCents(editing.targetCents),
        targetDate: editing.targetDate,
        notes: "",
      });
    } else {
      setGoalId("");
      setFields(defaultFields());
    }
    setFieldErrors({});
    setSubmitError(null);
  }, [open, editing]);

  useEffect(() => {
    if (editing === null && fields.name.trim().length > 0) {
      setGoalId(slugFromGoalName(fields.name));
    }
  }, [fields.name, editing]);

  if (!open) {
    return null;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    const id = editing?.goalId ?? goalId;
    const parsed = goalConfigFromForm(fields, id);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? "form";
        errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed.data);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not save goal");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center">
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="goal-modal-title"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="goal-modal-title" className="text-lg font-semibold text-slate-900">
            {editing === null ? "Add goal" : "Edit goal"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800"
          >
            Close
          </button>
        </div>

        {submitError !== null && (
          <p className="mt-3 text-sm text-red-700">{submitError}</p>
        )}

        <form className="mt-4 space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <label className="block text-sm font-medium text-slate-700">
            Name
            <input
              required
              value={fields.name}
              onChange={(e) => setFields((f) => ({ ...f, name: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {fieldErrors.name !== undefined && (
              <span className="mt-1 block text-xs text-red-600">{fieldErrors.name}</span>
            )}
          </label>

          {editing !== null && (
            <label className="block text-sm font-medium text-slate-700">
              Goal ID
              <input
                readOnly
                value={goalId}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600"
              />
            </label>
          )}

          <label className="block text-sm font-medium text-slate-700">
            Bucket
            <select
              value={fields.bucket}
              onChange={(e) =>
                setFields((f) => ({ ...f, bucket: e.target.value as GoalConfig["bucket"] }))
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            >
              {BucketEnum.options.map((b) => (
                <option key={b} value={b}>
                  {BUCKET_LABELS[b] ?? b}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Target amount (USD)
            <input
              inputMode="decimal"
              required
              placeholder="50000.00"
              value={fields.targetDollars}
              onChange={(e) => setFields((f) => ({ ...f, targetDollars: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {fieldErrors.targetCents !== undefined && (
              <span className="mt-1 block text-xs text-red-600">{fieldErrors.targetCents}</span>
            )}
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Target date
            <input
              type="date"
              required
              value={fields.targetDate}
              onChange={(e) => setFields((f) => ({ ...f, targetDate: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            {fieldErrors.targetDate !== undefined && (
              <span className="mt-1 block text-xs text-red-600">{fieldErrors.targetDate}</span>
            )}
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Notes (optional)
            <textarea
              rows={2}
              value={fields.notes}
              onChange={(e) => setFields((f) => ({ ...f, notes: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save goal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}