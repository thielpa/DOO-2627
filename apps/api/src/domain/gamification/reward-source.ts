import type { Reward } from "./reward";

export interface RewardSource {
  activeRewards(now: Date): Promise<Reward[]>;
}
