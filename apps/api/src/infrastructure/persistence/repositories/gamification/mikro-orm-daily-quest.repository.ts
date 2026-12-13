import type { EntityManager } from "@mikro-orm/postgresql";
import { UtcDay, type DailyQuest, type DailyQuestRepository } from "../../../../domain";
import {
  CorrectAnswersQuest,
  PlayMatchesQuest,
  WinMatchesQuest,
} from "../../../../domain";
import { DailyQuestRecord, type DailyQuestKind } from "../../schemas/gamification/daily-quest.schema";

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
  const validOn = UtcDay.fromInstant(record.validOn).toString();
  const createByType: Record<DailyQuestKind, (id: string, date: string) => DailyQuest> = {
    PLAY_MATCHES: PlayMatchesQuest.create,
    WIN_MATCHES: WinMatchesQuest.create,
    CORRECT_ANSWERS: CorrectAnswersQuest.create,
  };
  return createByType[record.questType](record.id, validOn);
}
