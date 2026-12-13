import { DomainError } from "../../shared/domain-error";
import type { FinishedMatch } from "../finished-match";
import type { Reward } from "../reward";
import type { RewardCounts } from "../reward-counts";
import { UtcDay } from "../../shared/utc-day";

/** A reward whose progress applies only to matches finished on one UTC calendar date. */
export abstract class DailyQuest implements Reward {
  readonly type = "DAILY_QUEST" as const;
  abstract readonly questType: "PLAY_MATCHES" | "WIN_MATCHES" | "CORRECT_ANSWERS";
  readonly validOn: string;
  private readonly utcDay: UtcDay;

  protected constructor(
    readonly id: string,
    readonly name: string,
    /** UTC calendar date in YYYY-MM-DD form; this is a date, not an instant. */
    validOn: string,
    readonly target: number,
    readonly rewardPoints: number,
  ) {
    if (!id) throw new DomainError("CONFLICT", "Daily quest ID cannot be empty");
    if (!name) throw new DomainError("CONFLICT", "Daily quest name cannot be empty");
    try {
      this.utcDay = UtcDay.fromString(validOn);
    } catch (error) {
      if (error instanceof DomainError) {
        throw new DomainError("CONFLICT", "Daily quest date must be a valid UTC date");
      }
      throw error;
    }
    this.validOn = this.utcDay.toString();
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
    return this.utcDay.contains(match.finishedAt);
  }

  isCompletedBy(counts: RewardCounts): boolean {
    return this.measure(counts) >= this.target;
  }

  progressOf(counts: RewardCounts): number {
    return Math.min(this.measure(counts), this.target);
  }

  protected abstract measure(counts: RewardCounts): number;
}
