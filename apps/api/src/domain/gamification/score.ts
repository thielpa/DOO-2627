import { DomainError } from "../shared/domain-error";

/** Why a player got points. */
export type ScoreReason = "MATCH_COMPLETED" | "MATCH_EXPIRED" | "REWARD_CLAIMED";

export class Score {
  constructor(
    readonly id: string,
    readonly playerId: string,
    readonly matchId: string | null,
    readonly points: number,
    readonly reason: ScoreReason,
    readonly calculatedAt: Date,
  ) {
    if ((reason === "REWARD_CLAIMED") !== (matchId === null)) {
      throw new DomainError(
        "CONFLICT",
        "Reward claim scores must not reference a match, and match scores must reference one",
      );
    }
    if (!Number.isInteger(points) || points < 0) {
      throw new DomainError("CONFLICT", "Points must be a whole number of at least 0");
    }
  }
}
