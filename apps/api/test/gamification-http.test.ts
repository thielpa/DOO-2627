import { describe, expect, it } from "bun:test";
import type { Leaderboard, MyBadges } from "../src/application";
import { FinishedMatch, RankedScoring, RewardProgress, Score } from "../src/domain";
import { createApp } from "../src/http/app";
import {
  ALLROUNDER_ID,
  badgesToSeed,
  FIRST_WIN_ID,
} from "../src/infrastructure/persistence/seed-badges";
import { inMemoryUseCases } from "./support/in-memory-repositories";

const now = new Date("2026-01-01T12:00:00Z");

function setUp() {
  const { useCases, scores, rewardProgresses } = inMemoryUseCases(
    [],
    [],
    { now: () => now },
    [],
    [...badgesToSeed],
  );
  const app = createApp({ useCases });

  async function login(username: string) {
    const response = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost" },
      body: JSON.stringify({ username, password: "secret" }),
    });
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    const { id } = (await response.json()) as { id: string };
    return { id, cookie };
  }

  const addPoints = (playerId: string, points: number) =>
    scores.save(
      new Score(crypto.randomUUID(), playerId, crypto.randomUUID(), points, "MATCH_COMPLETED", now),
    );

  const get = async <T>(path: string, cookie: string) =>
    (await app.request(path, { headers: { Cookie: cookie } })).json() as Promise<T>;

  return { app, login, addPoints, get, rewardProgresses };
}

describe("GET /api/leaderboard", () => {
  it("requires a session", async () => {
    const { app } = setUp();
    expect((await app.request("/api/leaderboard")).status).toBe(401);
  });

  it("ranks players by points, ties share a rank and are listed by username", async () => {
    const { login, addPoints, get } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    const carol = await login("carol");
    const dave = await login("dave");
    await addPoints(alice.id, 50);
    await addPoints(bob.id, 80);
    await addPoints(bob.id, 20);
    await addPoints(carol.id, 50);

    const board = await get<Leaderboard>("/api/leaderboard", carol.cookie);

    expect(board.top).toEqual([
      { rank: 1, playerId: bob.id, username: "bob", points: 100 },
      { rank: 2, playerId: alice.id, username: "alice", points: 50 },
      { rank: 2, playerId: carol.id, username: "carol", points: 50 },
    ]);
    expect(board.me).toEqual({ rank: 2, points: 50 });
    // dave has no score: not ranked
    expect((await get<Leaderboard>("/api/leaderboard", dave.cookie)).me).toBeNull();
  });

  it("shows only the top 20 and the player's own rank below them", async () => {
    const { login, addPoints, get } = setUp();
    for (let i = 0; i < 20; i++) {
      await addPoints((await login(`player${String(i).padStart(2, "0")}`)).id, 1000 - i);
    }
    const last = await login("last");
    await addPoints(last.id, 5);

    const board = await get<Leaderboard>("/api/leaderboard", last.cookie);

    expect(board.top).toHaveLength(20);
    expect(board.top.some((entry) => entry.playerId === last.id)).toBe(false);
    expect(board.me).toEqual({ rank: 21, points: 5 });
  });
});

describe("GET /api/me/badges", () => {
  it("requires a session", async () => {
    const { app } = setUp();
    expect((await app.request("/api/me/badges")).status).toBe(401);
  });

  it("lists every badge as locked, without progress, for a new player", async () => {
    const { login, get } = setUp();
    const alice = await login("alice");

    const badges = await get<MyBadges>("/api/me/badges", alice.cookie);

    expect(badges.earned).toEqual([]);
    expect(badges.locked.map((badge) => [badge.name, badge.progress])).toEqual([
      ["First win", 0],
      ["Quiz brain", 0],
      ["Allrounder", 0],
      ["Busy or brilliant", 0],
    ]);
    expect(badges.locked[0]).toMatchObject({ logo: "pi pi-trophy", description: "Win 1 match" });
  });

  it("separates earned badges from locked ones with their progress", async () => {
    const { login, get, rewardProgresses } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    const match = new FinishedMatch(
      "m1",
      "COMPLETED",
      "EASY",
      new RankedScoring(),
      [alice.id, bob.id],
      { [alice.id]: 10, [bob.id]: 0 },
      alice.id,
      null,
      now,
    );
    const firstWin = badgesToSeed.find((badge) => badge.id === FIRST_WIN_ID);
    const allrounder = badgesToSeed.find((badge) => badge.id === ALLROUNDER_ID);
    if (!firstWin || !allrounder) throw new Error("badges not seeded");
    const first = RewardProgress.start("p1", alice.id, FIRST_WIN_ID);
    first.evaluate(firstWin, match);
    const all = RewardProgress.start("p2", alice.id, ALLROUNDER_ID);
    all.evaluate(allrounder, match);
    await rewardProgresses.save(first, all);

    const badges = await get<MyBadges>("/api/me/badges", alice.cookie);

    expect(badges.earned).toEqual([
      expect.objectContaining({ id: FIRST_WIN_ID, name: "First win", earnedAt: now.toISOString() }),
    ]);
    // Allrounder: 1 of 5 wins (0.2), 10 of 50 answers (0.2)
    expect(badges.locked.find((badge) => badge.id === ALLROUNDER_ID)?.progress).toBe(0.2);
    expect(badges.locked.map((badge) => badge.id)).not.toContain(FIRST_WIN_ID);
    // Bob has nothing
    expect((await get<MyBadges>("/api/me/badges", bob.cookie)).earned).toEqual([]);
  });
});
