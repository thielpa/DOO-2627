import { DomainError } from "../shared/domain-error";

/** Why a player got points. */
export type ScoreReason = "MATCH_COMPLETED" | "MATCH_EXPIRED";

export class Score {
  constructor(
    readonly id: string,
    readonly playerId: string,
    readonly matchId: string,
    readonly points: number,
    readonly reason: ScoreReason,
    readonly calculatedAt: Date,
  ) {
    if (!Number.isInteger(points) || points < 0) {
      throw new DomainError("CONFLICT", "Points must be a whole number of at least 0");
    }
  }
}
