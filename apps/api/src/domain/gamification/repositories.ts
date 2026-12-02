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
