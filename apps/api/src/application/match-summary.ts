import type { Match, PlayerRepository } from "../domain";

/** NO_WINNER: the match expired before anyone answered a question. */
export type MatchResult = "WON" | "LOST" | "DRAW" | "NO_WINNER";

export interface MatchSummary {
  id: string;
  status: Match["status"];
  difficulty: Match["difficulty"];
  language: Match["language"];
  startedAt: string | null;
  opponentUsername: string;
  isYourTurn: boolean;
  /** Until when the player whose turn it is has to play; null once the match is over. */
  turnDeadline: string | null;
  yourScore: number;
  opponentScore: number;
  result: MatchResult | null;
}

/**
 * What a player may see of a match; the match decides which opponent results are revealed.
 * `usernames` maps player ids to usernames, see `opponentUsernames`.
 */
export function summarize(
  match: Match,
  viewerId: string,
  usernames: ReadonlyMap<string, string>,
): MatchSummary {
  return {
    id: match.id,
    status: match.status,
    difficulty: match.difficulty,
    language: match.language,
    startedAt: match.startedAt?.toISOString() ?? null,
    opponentUsername: usernames.get(match.opponentOf(viewerId)) ?? "Unknown player",
    isYourTurn: match.whoseTurn() === viewerId,
    turnDeadline: match.turnDeadline?.toISOString() ?? null,
    yourScore: match.scoreOf(viewerId),
    opponentScore: match.visibleOpponentScore(viewerId),
    result: resultFor(match, viewerId),
  };
}

function resultFor(match: Match, viewerId: string): MatchResult | null {
  if (!match.isOver()) return null;
  const winner = match.winner();
  if (winner === null) return match.status === "EXPIRED" ? "NO_WINNER" : "DRAW";
  return winner === viewerId ? "WON" : "LOST";
}

/** Usernames of the viewer's opponents in the given matches, by player id. */
export async function opponentUsernames(
  matches: readonly Match[],
  viewerId: string,
  players: PlayerRepository,
): Promise<Map<string, string>> {
  const opponentIds = [...new Set(matches.map((match) => match.opponentOf(viewerId)))];
  const opponents = await players.byIds(opponentIds);
  return new Map(opponents.map((player) => [player.id, player.username]));
}
