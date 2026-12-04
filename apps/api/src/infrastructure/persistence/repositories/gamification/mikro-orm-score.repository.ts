import { type EntityManager, raw } from "@mikro-orm/postgresql";
import { Score, type ScoreRepository } from "../../../../domain";

export class MikroOrmScoreRepository implements ScoreRepository {
  constructor(private readonly em: EntityManager) {}

  async existsForMatch(matchId: string): Promise<boolean> {
    return (await this.em.count(Score, { matchId })) > 0;
  }

  forPlayerInMatch(playerId: string, matchId: string): Promise<Score | null> {
    return this.em.findOne(Score, { playerId, matchId });
  }

  async totalPointsOf(playerId: string): Promise<number> {
    const [row] = await this.em
      .createQueryBuilder(Score)
      .select(raw("coalesce(sum(points), 0)::int as total"))
      .where({ playerId })
      .execute<{ total: number }[]>("all", false);
    return row?.total ?? 0;
  }

  async save(score: Score): Promise<void> {
    await this.em.persist(score).flush();
  }
}
