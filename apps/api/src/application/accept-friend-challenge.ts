import {
  DomainError,
  type FriendChallengeRepository,
  type MatchRepository,
  type PlayerRepository,
} from "../domain";
import { type FriendChallengeView, friendChallengeView } from "./friend-challenge-view";
import { createStartedMatch } from "./start-match";
import type { Transaction } from "./transaction";

export interface AcceptedFriendChallenge {
  challenge: FriendChallengeView;
  matchId: string;
}

export class AcceptFriendChallenge {
  constructor(
    private readonly challenges: FriendChallengeRepository,
    private readonly players: PlayerRepository,
    private readonly matches: MatchRepository,
    private readonly transaction: Transaction,
    private readonly now: () => Date,
    private readonly turnTimeoutMs: number,
  ) {}

  execute(challengeId: string, playerId: string): Promise<AcceptedFriendChallenge> {
    return this.transaction.run(async () => {
      const challenge = await this.challenges.byIdForUpdate(challengeId);
      if (!challenge) throw new DomainError("NOT_FOUND", "Challenge not found");

      const respondedAt = this.now();
      challenge.accept(playerId, respondedAt);
      const challenger = await this.players.byId(challenge.challengerPlayerId);
      if (!challenger) throw new DomainError("NOT_FOUND", "Challenge Player not found");
      const match = await createStartedMatch(
        this.matches,
        [challenge.challengerPlayerId, challenge.challengedPlayerId],
        "SOLO_FRIEND",
        // Friends could arrange who wins, so their matches earn no win bonus.
        "FRIENDLY",
        respondedAt,
        this.turnTimeoutMs,
        challenger.activeLanguage,
      );
      await this.challenges.save(challenge);
      return { challenge: await friendChallengeView(challenge, this.players), matchId: match.id };
    });
  }
}
