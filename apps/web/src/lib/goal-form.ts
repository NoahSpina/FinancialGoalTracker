import { GoalConfigSchema, parseDollarsToCents, type GoalConfig } from "@goal-tracker/shared";

export interface GoalFormFields {
  name: string;
  bucket: GoalConfig["bucket"];
  targetDollars: string;
  targetDate: string;
  notes: string;
}

/** URL-safe slug; strips `#` and other unsafe characters. */
export function slugFromGoalName(name: string): string {
  const lowered = name.trim().toLowerCase();
  const slug = lowered
    .replace(/#/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "goal";
}

export function goalConfigFromForm(fields: GoalFormFields, goalId: string) {
  const targetCents = parseDollarsToCents(fields.targetDollars.trim());
  const raw: Record<string, unknown> = {
    goalId,
    name: fields.name.trim(),
    bucket: fields.bucket,
    targetCents,
    targetDate: fields.targetDate.trim(),
  };
  const notes = fields.notes.trim();
  if (notes.length > 0) {
    raw.notes = notes;
  }
  return GoalConfigSchema.safeParse(raw);
}

export function dollarsStringFromCents(cents: number): string {
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const dollars = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  return `${negative ? "-" : ""}${dollars}.${String(remainder).padStart(2, "0")}`;
}