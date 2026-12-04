import { DomainError, type MatchRepository, type ScoreRepository } from "../../domain";

export interface MatchPoints {
  /** Null until the match is over and scored. */
  points: number | null;
}

export class GetMatchPoints {
  constructor(
    private readonly matches: MatchRepository,
    private readonly scores: ScoreRepository,
  ) {}

  async execute(matchId: string, playerId: string): Promise<MatchPoints> {
    const match = await this.matches.byId(matchId);
    if (!match) throw new DomainError("NOT_FOUND", "Match not found");
    match.assertParticipant(playerId);

    const score = await this.scores.forPlayerInMatch(playerId, matchId);
    return { points: score?.points ?? null };
  }
}
