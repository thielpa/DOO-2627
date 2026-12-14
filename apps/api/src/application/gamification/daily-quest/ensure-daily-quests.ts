import type { DailyQuestRepository } from "../../../domain";
import { CorrectAnswersQuest, PlayMatchesQuest, WinMatchesQuest } from "../../../domain";
import type { DailyQuest } from "../../../domain/gamification/quest/daily-quest";
import type { Transaction } from "../../transaction";

const questFactories = [
  {
    type: "PLAY_MATCHES",
    create: (id: string, validOn: string) => PlayMatchesQuest.create(id, validOn),
  },
  {
    type: "WIN_MATCHES",
    create: (id: string, validOn: string) => WinMatchesQuest.create(id, validOn),
  },
  {
    type: "CORRECT_ANSWERS",
    create: (id: string, validOn: string) => CorrectAnswersQuest.create(id, validOn),
  },
] as const;
const questOrder = new Map(questFactories.map(({ type }, index) => [type, index]));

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
      const missing = questFactories
        .filter(({ type }) => !existingTypes.has(type))
        .map(({ create }) => create(crypto.randomUUID(), validOn));

      await this.quests.saveForPlayerOn(playerId, validOn, missing);
      return [...existing, ...missing].sort(
        (left, right) =>
          (questOrder.get(left.questType) ?? 0) - (questOrder.get(right.questType) ?? 0),
      );
    });
  }
}
