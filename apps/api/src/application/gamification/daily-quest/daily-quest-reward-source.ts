import { type DailyQuest, type Reward, type RewardSource, UtcDay } from "../../../domain";
import type { EnsureDailyQuests } from "./ensure-daily-quests";

/** Supplies each player's own daily instances to the existing match reward evaluation flow. */
export class DailyQuestRewardSource implements RewardSource {
  constructor(private readonly ensureDailyQuests: Pick<EnsureDailyQuests, "execute">) {}

  async activeRewards(now: Date, playerId?: string): Promise<Reward[]> {
    if (!playerId) return [];
    const quests: DailyQuest[] = await this.ensureDailyQuests.execute(
      playerId,
      UtcDay.fromInstant(now).toString(),
    );
    return quests;
  }
}
