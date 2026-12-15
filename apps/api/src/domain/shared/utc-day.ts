import { DomainError } from "./domain-error";

/** An immutable UTC calendar day, distinct from an instant in time. */
export class UtcDay {
  private constructor(private readonly value: string) {
    Object.freeze(this);
  }

  /** Gets the UTC calendar day containing an instant. */
  static fromInstant(instant: Date): UtcDay {
    if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) {
      throw new DomainError("CONFLICT", "Instant must be a valid date");
    }
    const value = instant.toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new DomainError("CONFLICT", "Instant must fall within a four-digit UTC year");
    }
    return new UtcDay(value);
  }

  /** Parses a strict YYYY-MM-DD value and rejects impossible calendar dates. */
  static fromString(value: string): UtcDay {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new DomainError("CONFLICT", "UTC day must be a valid YYYY-MM-DD date");
    }
    const instant = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== value) {
      throw new DomainError("CONFLICT", "UTC day must be a valid YYYY-MM-DD date");
    }
    return new UtcDay(value);
  }

  /** Whether an instant falls on this UTC calendar day. */
  contains(instant: Date): boolean {
    if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) {
      throw new DomainError("CONFLICT", "Instant must be a valid date");
    }
    // Keep an otherwise valid instant outside the four-digit date range as a non-match.
    return instant.toISOString().slice(0, 10) === this.value;
  }

  /** Returns a new Date at midnight UTC for date-only persistence mappings. */
  toDate(): Date {
    return new Date(`${this.value}T00:00:00.000Z`);
  }

  toString(): string {
    return this.value;
  }
}
