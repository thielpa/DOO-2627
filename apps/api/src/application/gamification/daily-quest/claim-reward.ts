import {
  DomainError,
  RewardProgress,
  Score,
  type DailyQuestRepository,
  type RewardProgressRepository,
  type ScoreRepository,
} from "../../../domain";
import type { EventDispatcher } from "../../event-dispatcher";
import type { Transaction } from "../../transaction";

export interface ClaimRewardResult {
  questId: string;
  status: "CLAIMED";
  pointsAwarded: number;
  claimedAt: Date;
}

/** Atomically claims one player's completed daily quest and awards its score. */
export class ClaimReward {
  constructor(
    private readonly dailyQuests: DailyQuestRepository,
    private readonly progresses: RewardProgressRepository,
    private readonly scores: ScoreRepository,
    private readonly transaction: Transaction,
    private readonly events: EventDispatcher,
    private readonly now: () => Date,
  ) {}

  execute(playerId: string, questId: string): Promise<ClaimRewardResult> {
    return this.transaction.run(async () => {
      // ScoreFinishedMatch takes the same transaction-scoped lock before updating progress.
      await this.progresses.lockPlayer(playerId);
      const quest = await this.dailyQuests.byIdForPlayer(questId, playerId);
      if (!quest) throw new DomainError("NOT_FOUND", "Daily quest not found");

      const progress = (await this.progresses.forPlayer(playerId)).find(
        (candidate) => candidate.rewardId === quest.id,
      );
      if (!progress) {
        throw new DomainError("CONFLICT", "Only a completed, unclaimed quest can be claimed");
      }

      const claimedAt = this.now();
      progress.claim(quest, claimedAt);
      await this.progresses.save(progress);
      await this.scores.save(
        new Score(
          crypto.randomUUID(),
          playerId,
          null,
          quest.rewardPoints,
          "REWARD_CLAIMED",
          claimedAt,
        ),
      );
      await this.events.dispatch(progress.pullEvents());

      return {
        questId: quest.id,
        status: "CLAIMED",
        pointsAwarded: quest.rewardPoints,
        claimedAt,
      };
    });
  }
}
