import type { RewardCounts } from "../reward-counts";
import { DailyQuest } from "./daily-quest";

export class PlayMatchesQuest extends DailyQuest {
  readonly questType = "PLAY_MATCHES" as const;

  static create(id: string, validOn: string): PlayMatchesQuest {
    return new PlayMatchesQuest(id, validOn);
  }

  constructor(id: string, validOn: string) {
    super(id, "Play 3 matches", validOn, 3, 50);
  }

  protected measure(counts: RewardCounts): number {
    return counts.matchesPlayed;
  }
}
