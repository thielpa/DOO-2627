import type { EntityManager } from "@mikro-orm/postgresql";
import { Badge, type BadgeRepository } from "../../../../domain";

export class MikroOrmBadgeRepository implements BadgeRepository {
  constructor(private readonly em: EntityManager) {}

  all(): Promise<Badge[]> {
    return this.em.find(Badge, {}, { orderBy: { name: "asc" } });
  }

  async save(badge: Badge): Promise<void> {
    await this.em.persist(badge).flush();
  }
}
