import type { RewardType } from "../shared/events";
import type { FinishedMatch } from "./finished-match";

export interface Reward {
  readonly id: string;
  readonly type: RewardType;
  readonly name: string;
  /** Progress needed to complete the reward, e.g. 5 for "win 5 matches". */
  readonly target: number;
  progressFrom(match: FinishedMatch, playerId: string): number;
}
