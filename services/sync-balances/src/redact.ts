const REGISTERED = new Set<string>();
const EMBEDDED_CREDENTIALS = /https?:\/\/[^/\s]+:[^@\s/]+@/gi;
const BASIC_AUTH = /Basic [A-Za-z0-9+/=]+/gi;

export function registerSecret(value: string): void {
  if (value.length > 0) {
    REGISTERED.add(value);
  }
}

export function redactText(input: string): string {
  let out = input;
  for (const secret of REGISTERED) {
    if (secret.length === 0) {
      continue;
    }
    out = out.split(secret).join("[redacted]");
  }
  out = out.replace(EMBEDDED_CREDENTIALS, "https://[redacted]@");
  out = out.replace(BASIC_AUTH, "Basic [redacted]");
  return out;
}

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return redactText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      out[key] = redactValue(nested);
    }
    return out;
  }
  return value;
}