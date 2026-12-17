import type { MatchRepository, PlayerRepository } from "../domain";
import { type MatchSummary, opponentUsernames, summarize } from "./match-summary";

export class ListMyMatches {
  constructor(
    private readonly matches: MatchRepository,
    private readonly players: PlayerRepository,
  ) {}

  async execute(playerId: string): Promise<MatchSummary[]> {
    const matches = await this.matches.forPlayer(playerId);
    const usernames = await opponentUsernames(matches, playerId, this.players);
    return matches
      .sort((a, b) => (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0))
      .map((match) => summarize(match, playerId, usernames));
  }
}
