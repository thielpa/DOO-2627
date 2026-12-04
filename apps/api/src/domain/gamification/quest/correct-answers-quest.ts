import type { RewardCounts } from "../reward-counts";
import { DailyQuest } from "./daily-quest";

export class CorrectAnswersQuest extends DailyQuest {
  readonly questType = "CORRECT_ANSWERS" as const;

  static create(id: string, validOn: string): CorrectAnswersQuest {
    return new CorrectAnswersQuest(id, validOn);
  }

  constructor(id: string, validOn: string) {
    super(id, "Answer 10 questions correctly", validOn, 10, 40);
  }

  protected measure(counts: RewardCounts): number {
    return counts.correctAnswers;
  }
}
