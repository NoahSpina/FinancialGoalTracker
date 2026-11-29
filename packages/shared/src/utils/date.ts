/**
 * Business dates are civil `YYYY-MM-DD` values. Calendar arithmetic uses a
 * proleptic Gregorian day count so projections never call `new Date()`.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const NY_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

/** Calendar days added to a `YYYY-MM-DD` business date. Negative days move backward. */
export function addIsoDays(iso: string, days: number): string {
  if (!Number.isSafeInteger(days)) {
    throw new Error(`Days must be a safe integer: ${String(days)}`);
  }
  return epochDayToIsoDate(isoDateToEpochDay(iso) + days);
}

/** `toIso - fromIso` in calendar days. */
export function diffIsoDays(fromIso: string, toIso: string): number {
  return isoDateToEpochDay(toIso) - isoDateToEpochDay(fromIso);
}

/**
 * Format a `Date` or Unix epoch **seconds** as `YYYY-MM-DD` in `America/New_York`.
 * The number argument is seconds, not milliseconds.
 */
export function toNYDateString(date: Date | number): string {
  const instant = resolveInstant(date);
  const parts = NY_DATE.formatToParts(instant);
  const year = datePart(parts, "year");
  const month = datePart(parts, "month");
  const day = datePart(parts, "day");
  return `${year}-${month}-${day}`;
}

function resolveInstant(date: Date | number): Date {
  if (typeof date === "number") {
    if (!Number.isFinite(date)) {
      throw new Error(`Invalid epoch seconds: ${String(date)}`);
    }
    const instant = new Date(date * 1000);
    if (Number.isNaN(instant.getTime())) {
      throw new Error(`Invalid epoch seconds: ${String(date)}`);
    }
    return instant;
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error("Invalid date");
  }
  return date;
}

function datePart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  const found = parts.find((part) => part.type === type);
  if (found === undefined) {
    throw new Error(`Missing ${type} in America/New_York date`);
  }
  return found.value;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      return 0;
  }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isoDateToEpochDay(iso: string): number {
  const parts = parseIsoDate(iso);
  return civilToEpochDay(parts.year, parts.month, parts.day);
}

function parseIsoDate(iso: string): { year: number; month: number; day: number } {
  if (!isValidIsoDate(iso)) {
    throw new Error(`Invalid date: ${iso}`);
  }
  const match = ISO_DATE.exec(iso);
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  return { year, month, day };
}

function epochDayToIsoDate(epochDay: number): string {
  const { year, month, day } = epochDayToCivil(epochDay);
  const monthText = String(month).padStart(2, "0");
  const dayText = String(day).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${monthText}-${dayText}`;
}

/** Howard Hinnant's civil-from-days / days-from-civil, valid for dates this app stores. */
function civilToEpochDay(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month <= 2 ? month + 9 : month - 3;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function epochDayToCivil(epochDay: number): { year: number; month: number; day: number } {
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = month <= 2 ? y + 1 : y;
  return { year, month, day };
}
