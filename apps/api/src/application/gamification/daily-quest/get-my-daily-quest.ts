import type { RewardProgressRepository } from "../../../domain";
import { type RewardCounts, UtcDay } from "../../../domain";
import type { EnsureDailyQuests } from "./ensure-daily-quests";

export interface MyDailyQuestItem {
  id: string;
  name: string;
  target: number;
  rewardPoints: number;
  progress: number;
  status: "IN_PROGRESS" | "COMPLETED" | "CLAIMED";
}

export interface MyDailyQuest {
  validOn: string;
  quests: MyDailyQuestItem[];
}

export class GetMyDailyQuest {
  constructor(
    private readonly ensureDailyQuests: Pick<EnsureDailyQuests, "execute">,
    private readonly progresses: RewardProgressRepository,
    private readonly now: () => Date,
  ) {}

  async execute(playerId: string): Promise<MyDailyQuest> {
    const validOn = UtcDay.fromInstant(this.now()).toString();
    const [quests, progresses] = await Promise.all([
      this.ensureDailyQuests.execute(playerId, validOn),
      this.progresses.forPlayer(playerId),
    ]);
    const progressByReward = new Map(progresses.map((progress) => [progress.rewardId, progress]));

    return {
      validOn,
      quests: quests.map((quest) => {
        const progress = progressByReward.get(quest.id);
        const counts: RewardCounts = progress?.counts ?? {
          matchesPlayed: 0,
          matchesWon: 0,
          correctAnswers: 0,
        };
        return {
          id: quest.id,
          name: quest.name,
          target: quest.target,
          rewardPoints: quest.rewardPoints,
          progress: quest.progressOf(counts),
          status: progress?.status ?? "IN_PROGRESS",
        };
      }),
    };
  }
}
