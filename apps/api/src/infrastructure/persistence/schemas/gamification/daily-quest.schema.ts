import { EntitySchema } from "@mikro-orm/core";
import type { DailyQuestKind } from "../../../../domain/gamification/quest/daily-quest";

/** Persistence row joining one player's daily quest instance to its owner and UTC date. */
export class DailyQuestRecord {
  id!: string;
  playerId!: string;
  /** Written as a Date; read back from Postgres as a "YYYY-MM-DD" string. */
  validOn!: Date | string;
  questType!: DailyQuestKind;
}

export const DailyQuestSchema = new EntitySchema<DailyQuestRecord>({
  class: DailyQuestRecord,
  tableName: "daily_quest",
  properties: {
    id: { type: "uuid", primary: true },
    playerId: { type: "uuid", fieldName: "player_id" },
    validOn: { type: "date", fieldName: "valid_on" },
    questType: { type: "string", fieldName: "quest_type", length: 32 },
  },
  uniques: [
    {
      name: "daily_quest_player_date_type_unique",
      properties: ["playerId", "validOn", "questType"],
    },
  ],
});
