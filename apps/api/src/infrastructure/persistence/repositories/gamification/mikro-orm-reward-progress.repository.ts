import type { EntityManager } from "@mikro-orm/postgresql";
import { RewardProgress, type RewardProgressRepository } from "../../../../domain";

// Queries use the mapped field names (`_playerId`) because the domain keeps them private.
export class MikroOrmRewardProgressRepository implements RewardProgressRepository {
  constructor(private readonly em: EntityManager) {}

  async lockPlayer(playerId: string): Promise<void> {
    // Transaction-scoped advisory lock: released automatically on commit or rollback. A row lock
    // would not do, because a player's first progress for a reward does not exist yet.
    await this.em.execute("select pg_advisory_xact_lock(hashtext(?))", [
      `reward-progress:${playerId}`,
    ]);
  }

  forPlayer(playerId: string): Promise<RewardProgress[]> {
    // `refresh`: after waiting for the lock, use the rows as they are now, not an earlier copy.
    return this.em.find(RewardProgress, { _playerId: playerId } as object, { refresh: true });
  }

  async save(...progresses: RewardProgress[]): Promise<void> {
    if (progresses.length === 0) return;
    await this.em.persist(progresses).flush();
  }
}
