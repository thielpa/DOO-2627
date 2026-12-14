import type { DailyQuest, Reward, RewardSource } from "../../../domain";
import type { EnsureDailyQuests } from "./ensure-daily-quests";

/** Supplies each player's own daily instances to the existing match reward evaluation flow. */
export class DailyQuestRewardSource implements RewardSource {
  constructor(private readonly ensureDailyQuests: EnsureDailyQuests) {}

  async activeRewards(now: Date, playerId?: string): Promise<Reward[]> {
    if (!playerId) return [];
    const quests: DailyQuest[] = await this.ensureDailyQuests.execute(
      playerId,
      now.toISOString().slice(0, 10),
    );
    return quests;
  }
}
