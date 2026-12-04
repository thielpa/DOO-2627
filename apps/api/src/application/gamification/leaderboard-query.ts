export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  username: string;
  points: number;
}

export interface Leaderboard {
  top: LeaderboardEntry[];
  /** The asking player's rank and points; null while they have no score. */
  me: { rank: number; points: number } | null;
}

/**
 * Read side of the leaderboard: ranks players by their total points, which the Score and Account
 * tables hold, so it reads them directly instead of loading aggregates. Players with equal points
 * share a rank and are listed by username.
 */
export interface LeaderboardQuery {
  read(playerId: string, topSize: number): Promise<Leaderboard>;
}
