/**
 * Dollar amounts enter as decimal strings or numbers and leave as integer cents.
 * Scaling is done with decimal digits, never with `amount * 100`.
 */

export class MoneyParseError extends Error {
  override name = "MoneyParseError";

  constructor(message: string) {
    super(message);
  }
}

const EXACT_CENTS = /^([+-])?(\d+)(?:\.(\d{1,2}))?$/;
const DECIMAL_NUMBER = /^([+-])?(\d+)(?:\.(\d+))?$/;

/**
 * Parse a dollar amount into integer cents.
 *
 * Strings must already be exact cents (at most two decimal places). Numbers are
 * rounded half away from zero from their decimal representation, which keeps
 * values such as `19.99` and `0.29` from drifting through IEEE-754 scaling.
 */
export function parseDollarsToCents(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new MoneyParseError(`Invalid dollar amount: ${String(input)}`);
    }
    return parseCanonicalDollars(roundNumberToCentsString(input), input);
  }
  if (typeof input !== "string") {
    throw new MoneyParseError("Invalid dollar amount: expected a string or number");
  }
  return parseCanonicalDollars(input.trim(), input);
}

/** Format integer cents as a USD string, e.g. `1234567` -> `"$12,345.67"`. */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new MoneyParseError(`Invalid cents: ${String(cents)}`);
  }
  const negative = cents < 0;
  const absolute = Math.abs(cents);
  const dollars = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  const grouped = groupThousands(String(dollars));
  const fraction = String(remainder).padStart(2, "0");
  return `${negative ? "-" : ""}$${grouped}.${fraction}`;
}

function parseCanonicalDollars(canonical: string, original: string | number): number {
  const match = EXACT_CENTS.exec(canonical);
  const dollars = match?.[2];
  if (match === null || dollars === undefined) {
    throw new MoneyParseError(`Invalid dollar amount: ${describe(original)}`);
  }
  const fraction = (match[3] ?? "").padEnd(2, "0");
  const cents = toBigIntDigits(dollars) * 100n + toBigIntDigits(fraction);
  const signed = match[1] === "-" ? -cents : cents;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (signed > max || signed < -max) {
    throw new MoneyParseError(`Dollar amount exceeds safe integer cents: ${describe(original)}`);
  }
  return Number(signed);
}

function roundNumberToCentsString(value: number): string {
  if (Object.is(value, -0)) {
    return "0";
  }
  const raw = value.toString();
  const plain = /[eE]/.test(raw) ? expandExponential(value) : raw;
  return roundDecimalStringHalfAway(plain);
}

function expandExponential(value: number): string {
  const sign = value < 0 ? "-" : "";
  return sign + Math.abs(value).toFixed(12);
}

function roundDecimalStringHalfAway(raw: string): string {
  const match = DECIMAL_NUMBER.exec(raw);
  const wholeDigits = match?.[2];
  if (match === null || wholeDigits === undefined) {
    throw new MoneyParseError(`Invalid dollar amount: ${raw}`);
  }
  const sign = match[1] === "-" ? "-" : "";
  const fractionDigits = match[3] ?? "";
  if (fractionDigits.length <= 2) {
    return fractionDigits.length === 0 ? `${sign}${wholeDigits}` : `${sign}${wholeDigits}.${fractionDigits}`;
  }

  let whole = toBigIntDigits(wholeDigits);
  let cents = toBigIntDigits(fractionDigits.slice(0, 2));
  const next = fractionDigits[2] ?? "0";
  if (next >= "5") {
    cents += 1n;
    if (cents === 100n) {
      whole += 1n;
      cents = 0n;
    }
  }
  return `${sign}${whole.toString()}.${cents.toString().padStart(2, "0")}`;
}

function toBigIntDigits(digits: string): bigint {
  const normalized = digits.replace(/^0+(?=\d)/, "");
  return BigInt(normalized.length === 0 ? "0" : normalized);
}

function groupThousands(digits: string): string {
  const parts: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    parts.unshift(digits.slice(Math.max(0, end - 3), end));
  }
  return parts.join(",");
}

function describe(input: string | number): string {
  return typeof input === "string" ? JSON.stringify(input) : String(input);
}
