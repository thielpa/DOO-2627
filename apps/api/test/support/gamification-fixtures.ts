import type { Difficulty } from "../../src/domain";
import {
  type EndReason,
  FinishedMatch,
  RankedScoring,
  type Reward,
  type RewardCounts,
  type ScoringStrategy,
} from "../../src/domain";

export const finishedAt = new Date("2026-01-01T12:00:00Z");

/**
 * A finished match between alice and bob; alice won 3 : 1 unless stated otherwise. In an expired
 * match, the player who did not win missed the deadline (bob if nobody won).
 */
export function finishedMatch({
  matchId = "m1",
  endReason = "COMPLETED" as EndReason,
  difficulty = "EASY" as Difficulty,
  correctAnswers = { alice: 3, bob: 1 } as Record<string, number>,
  winnerId = "alice" as string | null,
  finishedAt: finishedAtValue = finishedAt,
  scoring = new RankedScoring() as ScoringStrategy,
} = {}): FinishedMatch {
  const missedByPlayerId = endReason === "EXPIRED" ? (winnerId === "bob" ? "alice" : "bob") : null;
  return new FinishedMatch(
    matchId,
    endReason,
    difficulty,
    scoring,
    ["alice", "bob"],
    correctAnswers,
    winnerId,
    missedByPlayerId,
    finishedAtValue,
  );
}

/** Stands in for a real kind of reward (badge, daily quest), which other parts add. */
export class FakeReward implements Reward {
  readonly type = "BADGE";
  readonly name = "Fake reward";

  constructor(
    readonly id: string,
    private readonly completedBy: (counts: RewardCounts) => boolean,
    private readonly applies: (match: FinishedMatch) => boolean = () => true,
  ) {}

  appliesTo(match: FinishedMatch): boolean {
    return this.applies(match);
  }

  isCompletedBy(counts: RewardCounts): boolean {
    return this.completedBy(counts);
  }
}

/** Completed by `target` wins. */
export const winMatches = (target: number, id = "fake-reward") =>
  new FakeReward(id, (counts) => counts.matchesWon >= target);

/** Completed by `target` matches played. */
export const playMatches = (target: number, id = "fake-reward") =>
  new FakeReward(id, (counts) => counts.matchesPlayed >= target);
