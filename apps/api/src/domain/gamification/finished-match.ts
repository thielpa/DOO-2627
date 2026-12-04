import type { Difficulty } from "../catalog/difficulty";
import type { MatchCompleted, MatchExpired } from "../shared/events";
import type { RewardCounts } from "./reward-counts";
import type { ScoreReason } from "./score";
import { SCORING_BY_MODE, type ScoringStrategy } from "./scoring-strategy";

export type EndReason = "COMPLETED" | "EXPIRED";

export class FinishedMatch {
  constructor(
    readonly matchId: string,
    readonly endReason: EndReason,
    readonly difficulty: Difficulty,
    /** Context of the Strategy pattern: the match delegates its points to this. */
    private readonly scoring: ScoringStrategy,
    readonly playerIds: readonly string[],
    private readonly correctAnswers: Readonly<Record<string, number>>,
    readonly winnerId: string | null,
    readonly missedByPlayerId: string | null,
    readonly finishedAt: Date,
  ) {}

  /** @param scoring defaults to the strategy for the scoring mode the match's creator chose */
  static from(
    event: MatchCompleted | MatchExpired,
    scoring: ScoringStrategy = SCORING_BY_MODE[event.scoringMode],
  ): FinishedMatch {
    return new FinishedMatch(
      event.matchId,
      event.type === "MatchCompleted" ? "COMPLETED" : "EXPIRED",
      event.difficulty,
      scoring,
      event.playerIds,
      event.scores,
      event.winnerId,
      event.type === "MatchExpired" ? event.missedByPlayerId : null,
      event.occurredAt,
    );
  }

  correctAnswersOf(playerId: string): number {
    return this.correctAnswers[playerId] ?? 0;
  }

  /** What this match adds to the counts of a player's rewards. */
  countsFor(playerId: string): RewardCounts {
    return {
      matchesPlayed: 1,
      matchesWon: this.winnerId === playerId ? 1 : 0,
      correctAnswers: this.correctAnswersOf(playerId),
    };
  }

  scoredCorrectAnswersOf(playerId: string): number {
    return this.endReason === "EXPIRED" ? 0 : this.correctAnswersOf(playerId);
  }

  pointsFor(playerId: string): number {
    return this.scoring.pointsFor(this, playerId);
  }

  get scoreReason(): ScoreReason {
    return this.endReason === "COMPLETED" ? "MATCH_COMPLETED" : "MATCH_EXPIRED";
  }

  /** An expired match without a winner expired before anyone answered a question. */
  wasPlayed(): boolean {
    return this.endReason === "COMPLETED" || this.winnerId !== null;
  }

  /**
   * Whether the match may count towards any reward of the player, checked before a reward is
   * asked. A player who missed the deadline gets nothing, so abandoning matches does not complete
   * rewards; a match nobody played counts for nobody.
   */
  countsForRewards(playerId: string): boolean {
    return this.wasPlayed() && playerId !== this.missedByPlayerId;
  }
}
