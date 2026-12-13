import {
  type GameMode,
  type Match,
  Match as MatchAggregate,
  type MatchRepository,
  type Language,
  type ScoringMode,
} from "../domain";

/** Shared Match creation policy used by random matchmaking and accepted friend challenges. */
export async function createStartedMatch(
  matches: MatchRepository,
  players: [string, string],
  mode: GameMode,
  scoringMode: ScoringMode,
  startedAt: Date,
  turnTimeoutMs: number,
  language: Language = "DE",
): Promise<Match> {
  const match = MatchAggregate.create(crypto.randomUUID(), players, mode, "EASY", scoringMode, {
    turnTimeoutMs,
    language,
  });
  match.start(startedAt);
  await matches.save(match);
  return match;
}
