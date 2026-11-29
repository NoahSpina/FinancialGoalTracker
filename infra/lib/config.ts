import type { App } from "aws-cdk-lib";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface GoalTrackerConfig {
  readonly partnerAEmail: string;
  readonly partnerBEmail: string;
  readonly sesFromEmail: string;
  readonly enableSchedules: boolean;
}

export function uniqueEmails(emails: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const email of emails) {
    const key = email.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(email);
  }
  return unique;
}

export function loadDeployConfig(app: App): GoalTrackerConfig {
  const partnerAEmail = readEmail(app, "PARTNER_A_EMAIL", "partnerAEmail");
  const partnerBEmail = readEmail(app, "PARTNER_B_EMAIL", "partnerBEmail");
  if (partnerAEmail.toLowerCase() === partnerBEmail.toLowerCase()) {
    throw new Error("PARTNER_A_EMAIL and PARTNER_B_EMAIL must be different addresses.");
  }
  const sesFromEmail = readEmail(app, "SES_FROM_EMAIL", "sesFromEmail", partnerAEmail);
  const enableSchedules = readBoolean(app, "ENABLE_SCHEDULES", "enableSchedules", false);
  return { partnerAEmail, partnerBEmail, sesFromEmail, enableSchedules };
}

function readEmail(app: App, envName: string, contextKey: string, fallback?: string): string {
  const raw = readRaw(app, envName, contextKey);
  if (raw === undefined || raw === "") {
    if (fallback !== undefined) {
      return fallback;
    }
    throw new Error(
      `${envName} must be an email address, set via the environment or -c ${contextKey}=...`,
    );
  }
  if (typeof raw !== "string") {
    throw new Error(`${envName} must be an email address.`);
  }
  const email = raw.trim();
  if (!EMAIL_PATTERN.test(email)) {
    throw new Error(`${envName} must be an email address. Received "${email}".`);
  }
  return email;
}

function readBoolean(app: App, envName: string, contextKey: string, fallback: boolean): boolean {
  const raw = readRaw(app, envName, contextKey);
  if (raw === undefined || raw === "") {
    return fallback;
  }
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "number") {
    if (raw === 1) {
      return true;
    }
    if (raw === 0) {
      return false;
    }
  }
  if (typeof raw === "string") {
    switch (raw.toLowerCase()) {
      case "true":
      case "1":
        return true;
      case "false":
      case "0":
        return false;
      default:
        break;
    }
  }
  throw new Error(`${envName} must be true or false. Received "${String(raw)}".`);
}

function readRaw(app: App, envName: string, contextKey: string): unknown {
  const fromEnv = process.env[envName];
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return fromEnv.trim();
  }
  return app.node.tryGetContext(contextKey) as unknown;
}
