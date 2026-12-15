import type { EntityManager } from "@mikro-orm/postgresql";
import { DailyQuest, type DailyQuestRepository, UtcDay } from "../../../../domain";
import { DailyQuestRecord } from "../../schemas/gamification/daily-quest.schema";

export class MikroOrmDailyQuestRepository implements DailyQuestRepository {
  constructor(private readonly em: EntityManager) {}

  async lockPlayerOnDate(playerId: string, validOn: string): Promise<void> {
    await this.em.execute("select pg_advisory_xact_lock(hashtext(?))", [
      `daily-quest:${playerId}:${validOn}`,
    ]);
  }

  async forPlayerOn(playerId: string, validOn: string): Promise<DailyQuest[]> {
    const records = await this.em.find(DailyQuestRecord, {
      playerId,
      validOn: dateFromUtcDay(validOn),
    });
    return records.map(toDomain);
  }

  async byIdForPlayer(id: string, playerId: string): Promise<DailyQuest | null> {
    const record = await this.em.findOne(DailyQuestRecord, { id, playerId });
    return record ? toDomain(record) : null;
  }

  async saveForPlayerOn(
    playerId: string,
    validOn: string,
    quests: readonly DailyQuest[],
  ): Promise<void> {
    if (quests.length === 0) return;
    const records = quests.map((quest) =>
      Object.assign(new DailyQuestRecord(), {
        id: quest.id,
        playerId,
        validOn: dateFromUtcDay(validOn),
        questType: quest.questType,
      }),
    );
    await this.em.persist(records).flush();
  }
}

function dateFromUtcDay(validOn: string): Date {
  return UtcDay.fromString(validOn).toDate();
}

function toDomain(record: DailyQuestRecord): DailyQuest {
  // Postgres returns a `date` column as a "YYYY-MM-DD" string, not as a Date.
  const validOn =
    typeof record.validOn === "string"
      ? UtcDay.fromString(record.validOn).toString()
      : UtcDay.fromInstant(record.validOn).toString();
  return DailyQuest.create(record.id, record.questType, validOn);
}
