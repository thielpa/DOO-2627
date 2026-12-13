import {
  DAILY_QUEST_DEFINITIONS,
  DailyQuest,
  type DailyQuestKind,
  type DailyQuestRepository,
} from "../../../domain";
import type { Transaction } from "../../transaction";

const questOrder = new Map<DailyQuestKind, number>(
  DAILY_QUEST_DEFINITIONS.map(({ questType }, index) => [questType, index]),
);

/** Lazily creates the complete daily set once for a player and UTC date. */
export class EnsureDailyQuests {
  constructor(
    private readonly quests: DailyQuestRepository,
    private readonly transaction: Transaction,
  ) {}

  execute(playerId: string, validOn: string): Promise<DailyQuest[]> {
    return this.transaction.run(async () => {
      await this.quests.lockPlayerOnDate(playerId, validOn);
      const existing = await this.quests.forPlayerOn(playerId, validOn);
      const existingTypes = new Set(existing.map((quest) => quest.questType));
      const missing = DAILY_QUEST_DEFINITIONS.filter(
        ({ questType }) => !existingTypes.has(questType),
      ).map(({ questType }) => DailyQuest.create(crypto.randomUUID(), questType, validOn));

      await this.quests.saveForPlayerOn(playerId, validOn, missing);
      return [...existing, ...missing].sort(
        (left, right) =>
          (questOrder.get(left.questType) ?? 0) - (questOrder.get(right.questType) ?? 0),
      );
    });
  }
}
