import { describe, expect, it } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { DailyQuest } from "../../../src/domain";
import { MikroOrmDailyQuestRepository } from "../../../src/infrastructure/persistence/repositories/gamification/mikro-orm-daily-quest.repository";
import {
  type DailyQuestRecord,
  DailyQuestSchema,
} from "../../../src/infrastructure/persistence/schemas/gamification/daily-quest.schema";

describe("MikroOrmDailyQuestRepository", () => {
  it("loads persisted records using their centralized quest definitions", async () => {
    const records = [
      {
        id: "q1",
        playerId: "p1",
        validOn: new Date("2026-03-10T00:00:00Z"),
        questType: "PLAY_MATCHES",
      },
      {
        id: "q2",
        playerId: "p1",
        validOn: new Date("2026-03-10T00:00:00Z"),
        questType: "WIN_MATCHES",
      },
      {
        id: "q3",
        playerId: "p1",
        validOn: new Date("2026-03-10T00:00:00Z"),
        questType: "CORRECT_ANSWERS",
      },
    ];
    let query: unknown;
    const em = {
      find: async (_entity: unknown, where: unknown) => {
        query = where;
        return records;
      },
    } as unknown as EntityManager;

    const quests = await new MikroOrmDailyQuestRepository(em).forPlayerOn("p1", "2026-03-10");

    expect(query).toEqual({ playerId: "p1", validOn: new Date("2026-03-10T00:00:00.000Z") });
    expect(quests).toEqual([
      DailyQuest.create("q1", "PLAY_MATCHES", "2026-03-10"),
      DailyQuest.create("q2", "WIN_MATCHES", "2026-03-10"),
      DailyQuest.create("q3", "CORRECT_ANSWERS", "2026-03-10"),
    ]);
    expect(quests.map((quest) => quest.validOn)).toEqual([
      "2026-03-10",
      "2026-03-10",
      "2026-03-10",
    ]);
  });

  it("loads records whose date column comes back from Postgres as a YYYY-MM-DD string", async () => {
    const em = {
      findOne: async () => ({
        id: "q1",
        playerId: "p1",
        validOn: "2026-03-10",
        questType: "PLAY_MATCHES",
      }),
    } as unknown as EntityManager;

    const quest = await new MikroOrmDailyQuestRepository(em).byIdForPlayer("q1", "p1");

    expect(quest).toEqual(DailyQuest.create("q1", "PLAY_MATCHES", "2026-03-10"));
  });

  it("persists only the quest identity, player, date, and type", async () => {
    let persisted: DailyQuestRecord[] = [];
    let flushed = false;
    const em = {
      persist: (records: DailyQuestRecord[]) => ({
        flush: async () => {
          persisted = records;
          flushed = true;
        },
      }),
    } as unknown as EntityManager;

    await new MikroOrmDailyQuestRepository(em).saveForPlayerOn("p1", "2026-03-10", [
      DailyQuest.create("q1", "PLAY_MATCHES", "2026-03-10"),
    ]);

    expect(persisted).toEqual([
      expect.objectContaining({
        id: "q1",
        playerId: "p1",
        validOn: new Date("2026-03-10T00:00:00.000Z"),
        questType: "PLAY_MATCHES",
      }),
    ]);
    expect(flushed).toBe(true);
  });

  it("uses a transaction-scoped player/date advisory lock", async () => {
    let call: unknown[] = [];
    const em = {
      execute: async (...args: unknown[]) => {
        call = args;
      },
    } as unknown as EntityManager;

    await new MikroOrmDailyQuestRepository(em).lockPlayerOnDate("p1", "2026-03-10");

    expect(call).toEqual([
      "select pg_advisory_xact_lock(hashtext(?))",
      ["daily-quest:p1:2026-03-10"],
    ]);
  });
});

describe("DailyQuestSchema", () => {
  it("stores UTC date identity and enforces one of each quest type per player and date", () => {
    expect(DailyQuestSchema.meta.tableName).toBe("daily_quest");
    expect(DailyQuestSchema.meta.properties?.validOn).toMatchObject({
      fieldName: "valid_on",
      type: "date",
    });
    expect(DailyQuestSchema.meta.uniques).toContainEqual(
      expect.objectContaining({
        name: "daily_quest_player_date_type_unique",
        properties: ["playerId", "validOn", "questType"],
      }),
    );
  });
});
