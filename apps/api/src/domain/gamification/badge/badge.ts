import type { RewardType } from "../../shared/events";
import type { Reward } from "../reward";
import type { RewardCounts } from "../reward-counts";
import type { Condition } from "./conditions";

/** A reward with a logo, earned once its condition is met. */
export class Badge implements Reward {
  constructor(
    readonly id: string,
    readonly name: string,
    /** Identifier of the logo the web app shows (a PrimeIcons class, e.g. `pi pi-trophy`). */
    readonly logo: string,
    readonly condition: Condition,
  ) {}

  // A getter, not a field: the ORM creates loaded entities without calling the constructor.
  get type(): RewardType {
    return "BADGE";
  }

  /** Every finished match counts; the condition decides when the badge is earned. */
  appliesTo(): boolean {
    return true;
  }

  isCompletedBy(counts: RewardCounts): boolean {
    return this.condition.isSatisfiedBy(counts);
  }

  /** How close the player is to earning the badge, from 0 to 1. */
  progressOf(counts: RewardCounts): number {
    return this.condition.progress(counts);
  }
}
