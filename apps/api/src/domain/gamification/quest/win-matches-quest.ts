import type { RewardCounts } from "../reward-counts";
import { DailyQuest } from "./daily-quest";

export class WinMatchesQuest extends DailyQuest {
  readonly questType = "WIN_MATCHES" as const;

  static create(id: string, validOn: string): WinMatchesQuest {
    return new WinMatchesQuest(id, validOn);
  }

  constructor(id: string, validOn: string) {
    super(id, "Win 1 match", validOn, 1, 30);
  }

  protected measure(counts: RewardCounts): number {
    return counts.matchesWon;
  }
}
