import type { EntityManager } from "@mikro-orm/postgresql";
import type { Leaderboard, LeaderboardEntry, LeaderboardQuery } from "../../../../application";

interface Row {
  rank: number;
  position: number;
  player_id: string;
  username: string;
  points: number;
}

export class MikroOrmLeaderboardQuery implements LeaderboardQuery {
  constructor(private readonly em: EntityManager) {}

  /**
   * One read query: the total points of every player with a score, ranked with a window function
   * (equal points, equal rank) and cut to the top rows plus the asking player's row.
   */
  async read(playerId: string, topSize: number): Promise<Leaderboard> {
    const rows = await this.em.execute<Row[]>(
      `with totals as (
         select s.player_id, p.username, sum(s.points)::int as points
         from "score" s
         join "player" p on p.id = s.player_id
         group by s.player_id, p.username
       ), ranked as (
         select player_id, username, points,
                rank() over (order by points desc)::int as rank,
                row_number() over (order by points desc, lower(username), username)::int as position
         from totals
       )
       select rank, position, player_id, username, points
       from ranked
       where position <= ? or player_id = ?
       order by position`,
      [topSize, playerId],
    );

    const top: LeaderboardEntry[] = rows
      .filter((row) => row.position <= topSize)
      .map((row) => ({
        rank: row.rank,
        playerId: row.player_id,
        username: row.username,
        points: row.points,
      }));
    const mine = rows.find((row) => row.player_id === playerId);
    return { top, me: mine ? { rank: mine.rank, points: mine.points } : null };
  }
}
