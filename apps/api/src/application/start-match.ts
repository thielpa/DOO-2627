import {
  type GameMode,
  type Language,
  type Match,
  Match as MatchAggregate,
  type MatchRepository,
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
  language: Language,
): Promise<Match> {
  const match = MatchAggregate.create(
    crypto.randomUUID(),
    players,
    mode,
    "EASY",
    scoringMode,
    language,
    {
      turnTimeoutMs,
    },
  );
  match.start(startedAt);
  await matches.save(match);
  return match;
}
