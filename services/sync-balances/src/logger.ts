import { redactValue } from "./redact.js";

export interface Logger {
  info(payload: Record<string, unknown>): void;
  warn(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
  getWarningCount(): number;
}

export function createLogger(): Logger {
  let warnings = 0;

  const emit = (level: "info" | "warn" | "error", payload: Record<string, unknown>): void => {
    const line = JSON.stringify(redactValue(payload));
    if (level === "info") {
      console.log(line);
    } else if (level === "warn") {
      warnings += 1;
      console.warn(line);
    } else {
      console.error(line);
    }
  };

  return {
    info(payload) {
      emit("info", payload);
    },
    warn(payload) {
      emit("warn", payload);
    },
    error(payload) {
      emit("error", payload);
    },
    getWarningCount() {
      return warnings;
    },
  };
}