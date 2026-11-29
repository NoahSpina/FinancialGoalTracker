import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Load infra/.env into process.env without overriding variables that are already set.
 * Supports `KEY=value`, quoted values, blank lines, `#` comments, and optional `export `.
 */
export function loadEnvFile(filePath?: string): void {
  const envPath =
    filePath ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../.env");
  if (!existsSync(envPath)) {
    return;
  }

  const text = readFileSync(envPath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    const stripped = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const separator = stripped.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const key = stripped.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    let value = stripped.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
