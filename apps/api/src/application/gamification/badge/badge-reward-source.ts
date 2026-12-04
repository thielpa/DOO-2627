import type { BadgeRepository, Reward, RewardSource } from "../../../domain";

/** Every badge is always active: there is no admin action to switch one on or off. */
export class BadgeRewardSource implements RewardSource {
  constructor(private readonly badges: BadgeRepository) {}

  activeRewards(): Promise<Reward[]> {
    return this.badges.all();
  }
}
