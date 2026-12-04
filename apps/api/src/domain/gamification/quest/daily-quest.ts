import { DomainError } from "../../shared/domain-error";
import type { FinishedMatch } from "../finished-match";
import type { Reward } from "../reward";
import type { RewardCounts } from "../reward-counts";

/** A reward whose progress applies only to matches finished on one UTC calendar date. */
export abstract class DailyQuest implements Reward {
  readonly type = "DAILY_QUEST" as const;
  abstract readonly questType: "PLAY_MATCHES" | "WIN_MATCHES" | "CORRECT_ANSWERS";

  protected constructor(
    readonly id: string,
    readonly name: string,
    /** UTC calendar date in YYYY-MM-DD form; this is a date, not an instant. */
    readonly validOn: string,
    readonly target: number,
    readonly rewardPoints: number,
  ) {
    if (!id) throw new DomainError("CONFLICT", "Daily quest ID cannot be empty");
    if (!name) throw new DomainError("CONFLICT", "Daily quest name cannot be empty");
    if (!isUtcDate(validOn)) {
      throw new DomainError("CONFLICT", "Daily quest date must be a valid UTC date");
    }
    if (!Number.isInteger(target) || target <= 0) {
      throw new DomainError("CONFLICT", "Daily quest target must be a positive whole number");
    }
    if (!Number.isInteger(rewardPoints) || rewardPoints <= 0) {
      throw new DomainError("CONFLICT", "Daily quest reward must be a positive whole number");
    }
  }

  /** Template Method: first scope the match to this UTC day, then measure its reward counts. */
  appliesTo(match: FinishedMatch): boolean {
    if (!Number.isFinite(match.finishedAt.getTime())) {
      throw new DomainError("CONFLICT", "Finished match time must be a valid date");
    }
    return match.finishedAt.toISOString().slice(0, 10) === this.validOn;
  }

  isCompletedBy(counts: RewardCounts): boolean {
    return this.measure(counts) >= this.target;
  }

  progressOf(counts: RewardCounts): number {
    return Math.min(this.measure(counts), this.target);
  }

  protected abstract measure(counts: RewardCounts): number;
}

function isUtcDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
