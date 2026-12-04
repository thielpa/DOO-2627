import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import { MikroOrmLeaderboardQuery } from "../../src/infrastructure/persistence/repositories/gamification/mikro-orm-leaderboard.query";
import { requireFriendChallengeTestDatabaseUrl } from "./friend-challenge-test-database";

// Uses the same dedicated test database as the other PostgreSQL integration tests.
const testDatabaseUrl = requireFriendChallengeTestDatabaseUrl(
  process.env.FRIEND_CHALLENGE_TEST_DATABASE_URL,
);
const schemaName = `leaderboard_test_${crypto.randomUUID().replaceAll("-", "")}`;

describe("MikroOrmLeaderboardQuery (PostgreSQL)", () => {
  let orm: MikroORM;
  let query: MikroOrmLeaderboardQuery;

  beforeAll(async () => {
    // One connection, so the search_path set below applies to every query.
    orm = await MikroORM.init({
      clientUrl: testDatabaseUrl,
      entities: [],
      discovery: { warnWhenNoEntities: false },
      pool: { min: 1, max: 1 },
    });
    const connection = orm.em.getConnection();
    await connection.execute(`create schema "${schemaName}"`);
    await connection.execute(`set search_path to "${schemaName}"`);
    await connection.execute(
      `create table "player" ("id" uuid primary key, "username" varchar(255) not null)`,
    );
    await connection.execute(
      `create table "score" ("id" uuid primary key, "player_id" uuid not null, "match_id" uuid not null, "points" int not null)`,
    );
    query = new MikroOrmLeaderboardQuery(orm.em.fork());
  });

  afterAll(async () => {
    if (orm) {
      await orm.em.getConnection().execute(`drop schema "${schemaName}" cascade`);
      await orm.close(true);
    }
  });

  async function addPlayer(username: string, ...points: number[]) {
    const id = crypto.randomUUID();
    const connection = orm.em.getConnection();
    await connection.execute(`insert into "player" values (?, ?)`, [id, username]);
    for (const p of points) {
      await connection.execute(`insert into "score" values (?, ?, ?, ?)`, [
        crypto.randomUUID(),
        id,
        crypto.randomUUID(),
        p,
      ]);
    }
    return id;
  }

  it("ranks the summed points, ties share a rank and are listed by username", async () => {
    const carol = await addPlayer("carol", 30, 20);
    await addPlayer("alice", 50);
    const bob = await addPlayer("Bob", 100, 20);
    const nobody = await addPlayer("nobody");

    const board = await query.read(carol, 20);

    expect(board.top.map(({ rank, username, points }) => [rank, username, points])).toEqual([
      [1, "Bob", 120],
      [2, "alice", 50],
      [2, "carol", 50],
    ]);
    expect(board.me).toEqual({ rank: 2, points: 50 });
    expect(board.top.find((entry) => entry.playerId === bob)?.rank).toBe(1);
    // A player without any score is not ranked.
    expect((await query.read(nobody, 20)).me).toBeNull();
  });

  it("returns the own rank of a player below the top", async () => {
    const low = await addPlayer("zed", 1);

    const board = await query.read(low, 2);

    expect(board.top).toHaveLength(2);
    expect(board.top.map((entry) => entry.playerId)).not.toContain(low);
    expect(board.me).toEqual({ rank: 4, points: 1 });
  });
});
