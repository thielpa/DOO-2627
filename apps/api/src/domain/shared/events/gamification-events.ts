import type { DomainEvent } from "./domain-event";

export type RewardType = "BADGE" | "DAILY_QUEST";

export interface RewardCompleted extends DomainEvent {
  readonly type: "RewardCompleted";
  readonly version: 1;
  readonly rewardId: string;
  readonly rewardType: RewardType;
  readonly rewardName: string;
  readonly playerId: string;
  readonly matchId: string;
}

export interface RewardClaimed extends DomainEvent {
  readonly type: "RewardClaimed";
  readonly version: 1;
  readonly rewardId: string;
  readonly rewardType: RewardType;
  readonly rewardName: string;
  readonly playerId: string;
  readonly pointsAwarded: number;
}

export type GamificationEvent = RewardCompleted | RewardClaimed;
