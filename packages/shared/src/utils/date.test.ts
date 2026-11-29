import { describe, expect, it } from "vitest";

import { addIsoDays, diffIsoDays, isValidIsoDate, toNYDateString } from "./date";

function epochSeconds(utc: string): number {
  return Date.parse(utc) / 1000;
}

describe("toNYDateString", () => {
  it("rolls the date at midnight Eastern Standard Time", () => {
    expect(toNYDateString(epochSeconds("2024-01-15T04:59:59Z"))).toBe("2024-01-14");
    expect(toNYDateString(epochSeconds("2024-01-15T05:00:00Z"))).toBe("2024-01-15");
    expect(toNYDateString(new Date("2024-01-15T04:59:59Z"))).toBe("2024-01-14");
    expect(toNYDateString(new Date("2024-01-15T05:00:00Z"))).toBe("2024-01-15");
  });

  it("rolls the date at midnight Eastern Daylight Time", () => {
    expect(toNYDateString(epochSeconds("2024-07-15T03:59:59Z"))).toBe("2024-07-14");
    expect(toNYDateString(epochSeconds("2024-07-15T04:00:00Z"))).toBe("2024-07-15");
    expect(toNYDateString(new Date("2024-07-15T03:59:59Z"))).toBe("2024-07-14");
  });

  it("uses EST at midnight on the spring-forward day", () => {
    expect(toNYDateString(epochSeconds("2024-03-10T04:59:59Z"))).toBe("2024-03-09");
    expect(toNYDateString(epochSeconds("2024-03-10T05:00:00Z"))).toBe("2024-03-10");
  });

  it("uses EDT at midnight on the fall-back day", () => {
    expect(toNYDateString(epochSeconds("2024-11-03T03:59:59Z"))).toBe("2024-11-02");
    expect(toNYDateString(epochSeconds("2024-11-03T04:00:00Z"))).toBe("2024-11-03");
    expect(toNYDateString(epochSeconds("2024-11-03T05:30:00Z"))).toBe("2024-11-03");
    expect(toNYDateString(epochSeconds("2024-11-03T06:30:00Z"))).toBe("2024-11-03");
  });

  it("formats the unix epoch in New York", () => {
    expect(toNYDateString(0)).toBe("1969-12-31");
  });

  it("rejects invalid instants", () => {
    expect(() => toNYDateString(Number.NaN)).toThrow(/Invalid epoch seconds/);
    expect(() => toNYDateString(new Date("not-a-date"))).toThrow(/Invalid date/);
  });
});

describe("calendar dates", () => {
  it("accepts real dates and rejects impossible ones", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2000-02-29")).toBe(true);
    expect(isValidIsoDate("2023-02-29")).toBe(false);
    expect(isValidIsoDate("1900-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-30")).toBe(false);
    expect(isValidIsoDate("2024-04-31")).toBe(false);
    expect(isValidIsoDate("2024-13-01")).toBe(false);
    expect(isValidIsoDate("20240101")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
  });

  it("adds days across leap day, month, and year boundaries", () => {
    expect(addIsoDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addIsoDays("2024-02-28", 2)).toBe("2024-03-01");
    expect(addIsoDays("2023-02-28", 1)).toBe("2023-03-01");
    expect(addIsoDays("1900-02-28", 1)).toBe("1900-03-01");
    expect(addIsoDays("2000-02-28", 1)).toBe("2000-02-29");
    expect(addIsoDays("2024-12-31", 1)).toBe("2025-01-01");
    expect(addIsoDays("1970-01-01", -1)).toBe("1969-12-31");
  });

  it("counts calendar days between dates", () => {
    expect(diffIsoDays("2024-01-01", "2024-01-31")).toBe(30);
    expect(diffIsoDays("2024-02-28", "2024-03-01")).toBe(2);
    expect(diffIsoDays("2024-03-01", "2024-02-28")).toBe(-2);
  });

  it("rejects invalid dates passed to arithmetic", () => {
    expect(() => addIsoDays("2024-02-30", 1)).toThrow(/Invalid date/);
    expect(() => diffIsoDays("2024-01-01", "nope")).toThrow(/Invalid date/);
  });
});
