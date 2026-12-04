import type { Badge } from "./badge/badge";
import type { DailyQuest } from "./quest/daily-quest";
import type { RewardProgress } from "./reward-progress";
import type { Score } from "./score";

export interface ScoreRepository {
  existsForMatch(matchId: string): Promise<boolean>;
  forPlayerInMatch(playerId: string, matchId: string): Promise<Score | null>;
  totalPointsOf(playerId: string): Promise<number>;
  save(score: Score): Promise<void>;
}

export interface RewardProgressRepository {
  lockPlayer(playerId: string): Promise<void>;
  forPlayer(playerId: string): Promise<RewardProgress[]>;
  save(...progresses: RewardProgress[]): Promise<void>;
}

export interface BadgeRepository {
  all(): Promise<Badge[]>;
  save(badge: Badge): Promise<void>;
}

export interface DailyQuestRepository {
  /** Serialize lazy creation of the three quest rows within the caller's transaction. */
  lockPlayerOnDate(playerId: string, validOn: string): Promise<void>;
  forPlayerOn(playerId: string, validOn: string): Promise<DailyQuest[]>;
  byIdForPlayer(id: string, playerId: string): Promise<DailyQuest | null>;
  saveForPlayerOn(playerId: string, validOn: string, quests: readonly DailyQuest[]): Promise<void>;
}
