import type { Difficulty } from "../catalog/difficulty";
import type { ScoringMode } from "../shared/events";
import type { FinishedMatch } from "./finished-match";

export const POINTS_PER_CORRECT_ANSWER: Readonly<Record<Difficulty, number>> = {
  EASY: 5,
  MEDIUM: 10,
  HARD: 20,
};
export const WIN_BONUS = 25;

/**
 * Strategy (GoF): how a finished match turns into points. Whoever
 * creates the match chooses it (see `ScoringMode`); the FinishedMatch holds it and delegates.
 */
export interface ScoringStrategy {
  pointsFor(match: FinishedMatch, playerId: string): number;
}

/** Points for every correct answer, by difficulty, plus the win bonus for the winner. */
export class RankedScoring implements ScoringStrategy {
  pointsFor(match: FinishedMatch, playerId: string): number {
    return answerPoints(match, playerId) + (match.winnerId === playerId ? WIN_BONUS : 0);
  }
}

/** Points for every correct answer only: friends could arrange who wins, so winning earns nothing. */
export class FriendlyScoring implements ScoringStrategy {
  pointsFor(match: FinishedMatch, playerId: string): number {
    return answerPoints(match, playerId);
  }
}

/** The strategy for each scoring mode a match can be created with. */
export const SCORING_BY_MODE: Readonly<Record<ScoringMode, ScoringStrategy>> = {
  RANKED: new RankedScoring(),
  FRIENDLY: new FriendlyScoring(),
};

function answerPoints(match: FinishedMatch, playerId: string): number {
  return match.scoredCorrectAnswersOf(playerId) * POINTS_PER_CORRECT_ANSWER[match.difficulty];
}
