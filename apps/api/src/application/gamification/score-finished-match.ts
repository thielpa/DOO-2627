import {
  FinishedMatch,
  type MatchCompleted,
  type MatchExpired,
  RewardProgress,
  type RewardProgressRepository,
  type RewardSource,
  Score,
  type ScoreRepository,
} from "../../domain";
import type { EventDispatcher } from "../event-dispatcher";

export class ScoreFinishedMatch {
  constructor(
    private readonly scores: ScoreRepository,
    private readonly progresses: RewardProgressRepository,
    private readonly rewardSources: readonly RewardSource[],
    private readonly events: EventDispatcher,
    private readonly now: () => Date,
  ) {}

  async handle(event: MatchCompleted | MatchExpired): Promise<void> {
    const match = FinishedMatch.from(event);
    const now = this.now();
    // An event may be delivered twice
    if (await this.scores.existsForMatch(match.matchId)) return;

    await this.awardPoints(match, now);
    await this.evaluateRewards(match, match.finishedAt);
  }

  private async awardPoints(match: FinishedMatch, now: Date): Promise<void> {
    for (const playerId of match.playerIds) {
      await this.scores.save(
        new Score(
          crypto.randomUUID(),
          playerId,
          match.matchId,
          match.pointsFor(playerId),
          match.scoreReason,
          now,
        ),
      );
    }
  }

  private async evaluateRewards(match: FinishedMatch, now: Date): Promise<void> {
    const rewardsByPlayer = new Map(
      await Promise.all(
        match.playerIds.map(
          async (playerId) =>
            [
              playerId,
              (
                await Promise.all(
                  this.rewardSources.map((source) => source.activeRewards(now, playerId)),
                )
              ).flat(),
            ] as const,
        ),
      ),
    );
    if ([...rewardsByPlayer.values()].every((rewards) => rewards.length === 0)) return;

    // Another match of the same player may finish at the same time. Locked in a fixed order, so
    // two matches sharing both players cannot wait for each other.
    const playerIds = [...match.playerIds].sort();
    for (const playerId of playerIds) {
      await this.progresses.lockPlayer(playerId);
    }

    const changed: RewardProgress[] = [];
    for (const playerId of playerIds) {
      const rewards = rewardsByPlayer.get(playerId) ?? [];
      const progressByReward = new Map(
        (await this.progresses.forPlayer(playerId)).map((p) => [p.rewardId, p]),
      );
      for (const reward of rewards) {
        const progress =
          progressByReward.get(reward.id) ??
          RewardProgress.start(crypto.randomUUID(), playerId, reward.id);
        if (progress.evaluate(reward, match)) changed.push(progress);
      }
    }
    await this.progresses.save(...changed);
    await this.events.dispatch(changed.flatMap((progress) => progress.pullEvents()));
  }
}
