import type { Difficulty } from "../../src/domain";
import {
  type EndReason,
  FinishedMatch,
  RankedScoring,
  type Reward,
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
    finishedAt,
  );
}

/** Stands in for a real kind of reward (badge, daily quest), which other parts add. */
export class FakeReward implements Reward {
  readonly type = "BADGE";
  readonly name = "Fake reward";

  constructor(
    readonly id: string,
    readonly target: number,
    private readonly worth: (match: FinishedMatch, playerId: string) => number,
  ) {}

  progressFrom(match: FinishedMatch, playerId: string): number {
    return this.worth(match, playerId);
  }
}

/** One step per win. */
export const winMatches = (target: number, id = "fake-reward") =>
  new FakeReward(id, target, (match, playerId) => (match.winnerId === playerId ? 1 : 0));

/** One step per match. */
export const playMatches = (target: number, id = "fake-reward") =>
  new FakeReward(id, target, () => 1);
