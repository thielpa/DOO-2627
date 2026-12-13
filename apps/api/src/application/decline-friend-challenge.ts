import { DomainError, type FriendChallengeRepository, type PlayerRepository } from "../domain";
import { type FriendChallengeView, friendChallengeView } from "./friend-challenge-view";
import type { Transaction } from "./transaction";

export class DeclineFriendChallenge {
  constructor(
    private readonly challenges: FriendChallengeRepository,
    private readonly players: PlayerRepository,
    private readonly transaction: Transaction,
    private readonly now: () => Date,
  ) {}

  execute(challengeId: string, playerId: string): Promise<FriendChallengeView> {
    return this.transaction.run(async () => {
      const challenge = await this.challenges.byIdForUpdate(challengeId);
      if (!challenge) throw new DomainError("NOT_FOUND", "Challenge not found");

      challenge.decline(playerId, this.now());
      await this.challenges.save(challenge);
      return friendChallengeView(challenge, this.players);
    });
  }
}
