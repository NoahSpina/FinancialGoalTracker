export interface Logger {
  info(payload: Record<string, unknown>): void;
  warn(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
}

export function createLogger(): Logger {
  return {
    info(payload) {
      console.log(JSON.stringify(payload));
    },
    warn(payload) {
      console.warn(JSON.stringify(payload));
    },
    error(payload) {
      console.error(JSON.stringify(payload));
    },
  };
}