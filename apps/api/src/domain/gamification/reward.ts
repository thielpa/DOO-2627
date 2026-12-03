import type { RewardType } from "../shared/events";
import type { FinishedMatch } from "./finished-match";
import type { RewardCounts } from "./reward-counts";

export interface Reward {
  readonly id: string;
  readonly type: RewardType;
  readonly name: string;
  /** Whether the match counts towards this reward at all (e.g. a daily quest of one category). */
  appliesTo(match: FinishedMatch): boolean;
  /** Whether the player's counts, summed over the matches that applied, complete the reward. */
  isCompletedBy(counts: RewardCounts): boolean;
}
