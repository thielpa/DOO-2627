import type { Leaderboard, LeaderboardQuery } from "./leaderboard-query";

export const LEADERBOARD_SIZE = 20;

export class GetLeaderboard {
  constructor(private readonly leaderboard: LeaderboardQuery) {}

  execute(playerId: string): Promise<Leaderboard> {
    return this.leaderboard.read(playerId, LEADERBOARD_SIZE);
  }
}
