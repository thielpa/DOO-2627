import type { Reward } from "./reward";

export interface RewardSource {
  activeRewards(now: Date, playerId?: string): Promise<Reward[]>;
}
