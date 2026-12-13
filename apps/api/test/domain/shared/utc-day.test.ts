import { describe, expect, it } from "bun:test";
import { DomainError, UtcDay } from "../../../src/domain";

describe("UtcDay", () => {
  it("parses and formats a strict calendar date", () => {
    expect(UtcDay.fromString("2024-02-29").toString()).toBe("2024-02-29");
    expect(() => UtcDay.fromString("2024-2-29")).toThrow(DomainError);
    expect(() => UtcDay.fromString("2026-02-30")).toThrow(DomainError);
  });

  it("derives the date from the UTC instant, including offset instants", () => {
    expect(UtcDay.fromInstant(new Date("2026-03-10T23:59:59.999Z")).toString()).toBe(
      "2026-03-10",
    );
    expect(UtcDay.fromInstant(new Date("2026-03-11T00:00:00.000Z")).toString()).toBe(
      "2026-03-11",
    );
    expect(UtcDay.fromInstant(new Date("2026-03-11T00:30:00+02:00")).toString()).toBe(
      "2026-03-10",
    );
  });

  it("contains instants from UTC midnight up to, but not including, next midnight", () => {
    const day = UtcDay.fromString("2026-03-10");

    expect(day.contains(new Date("2026-03-10T00:00:00.000Z"))).toBe(true);
    expect(day.contains(new Date("2026-03-10T23:59:59.999Z"))).toBe(true);
    expect(day.contains(new Date("2026-03-11T00:00:00.000Z"))).toBe(false);
    expect(day.contains(new Date("2026-03-09T23:59:59.999Z"))).toBe(false);
  });

  it("rejects invalid instants and returns a fresh UTC-midnight Date", () => {
    const day = UtcDay.fromString("2026-03-10");
    const persistedDate = day.toDate();

    expect(() => UtcDay.fromInstant(new Date(Number.NaN))).toThrow(DomainError);
    expect(() => day.contains(new Date(Number.NaN))).toThrow(DomainError);
    expect(persistedDate.toISOString()).toBe("2026-03-10T00:00:00.000Z");
    persistedDate.setUTCDate(11);
    expect(day.toString()).toBe("2026-03-10");
    expect(Object.isFrozen(day)).toBe(true);
  });
});
