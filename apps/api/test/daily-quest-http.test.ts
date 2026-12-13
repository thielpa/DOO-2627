import { describe, expect, it } from "bun:test";
import { RewardProgress } from "../src/domain";
import { createApp } from "../src/http/app";
import { finishedMatch } from "./support/gamification-fixtures";
import { inMemoryUseCases } from "./support/in-memory-repositories";

function setUp(initialTime = new Date("2026-03-10T12:00:00.000Z")) {
  let now = initialTime;
  const context = inMemoryUseCases([], [], { now: () => now });
  const app = createApp({ useCases: context.useCases });

  async function login(username: string) {
    const response = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost" },
      body: JSON.stringify({ username, password: "secret" }),
    });
    const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
    return { cookie, identity: (await response.json()) as { id: string; username: string } };
  }

  async function get(cookie: string, extraHeaders: Record<string, string> = {}) {
    return app.request("/api/me/daily-quest", {
      headers: { Cookie: cookie, ...extraHeaders },
    });
  }

  return {
    app,
    context,
    get,
    login,
    setNow(value: string) {
      now = new Date(value);
    },
  };
}

describe("GET /api/me/daily-quest", () => {
  it("requires a session", async () => {
    const { app } = setUp();
    expect((await app.request("/api/me/daily-quest")).status).toBe(401);
  });

  it("creates all three daily quest types on first use", async () => {
    const { get, login, context } = setUp();
    const { cookie, identity } = await login("alice");

    const response = await get(cookie);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result).toMatchObject({
      validOn: "2026-03-10",
      quests: [
        { name: "Play 3 matches", target: 3, rewardPoints: 50, progress: 0 },
        { name: "Win 1 match", target: 1, rewardPoints: 30, progress: 0 },
        { name: "Answer 10 questions correctly", target: 10, rewardPoints: 40, progress: 0 },
      ],
    });
    expect(await context.dailyQuests.forPlayerOn(identity.id, "2026-03-10")).toHaveLength(3);
  });

  it("reuses the same instances and preserves persisted progress on repeated GETs", async () => {
    const { get, login, context } = setUp();
    const { cookie, identity } = await login("alice");
    const first = (await (await get(cookie)).json()) as {
      quests: { id: string; name: string; progress: number }[];
    };
    const playQuest = (await context.dailyQuests.forPlayerOn(identity.id, "2026-03-10")).find(
      (quest) => quest.questType === "PLAY_MATCHES",
    );
    if (!playQuest) throw new Error("play quest was not created");
    const progress = RewardProgress.start(crypto.randomUUID(), identity.id, playQuest.id);
    progress.evaluate(
      playQuest,
      finishedMatch({ finishedAt: new Date("2026-03-10T18:00:00.000Z") }),
    );
    await context.rewardProgresses.save(progress);

    const second = (await (await get(cookie)).json()) as typeof first;

    expect(second.quests.map((quest) => quest.id)).toEqual(first.quests.map((quest) => quest.id));
    expect(second.quests.find((quest) => quest.name === "Play 3 matches")?.progress).toBe(1);
    expect(await context.dailyQuests.forPlayerOn(identity.id, "2026-03-10")).toHaveLength(3);
  });

  it("keeps each player's daily set isolated and ignores X-Player-Id", async () => {
    const { get, login } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    const aliceResult = (await (await get(alice.cookie)).json()) as {
      quests: { id: string }[];
    };
    const bobResult = (await (
      await get(bob.cookie, { "X-Player-Id": alice.identity.id })
    ).json()) as {
      quests: { id: string }[];
    };

    expect(bobResult.quests.map((quest) => quest.id)).not.toEqual(
      aliceResult.quests.map((quest) => quest.id),
    );
  });

  it("persists quest progress from completed matches and returns it on GET", async () => {
    const { get, login, context } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    await context.useCases.gamificationEventHandlers.MatchCompleted({
      eventId: crypto.randomUUID(),
      type: "MatchCompleted",
      version: 1,
      occurredAt: new Date("2026-03-10T18:00:00.000Z"),
      matchId: "match-1",
      playerIds: [alice.identity.id, bob.identity.id],
      scores: { [alice.identity.id]: 3, [bob.identity.id]: 1 },
      winnerId: alice.identity.id,
      difficulty: "EASY",
      scoringMode: "RANKED",
    });

    const result = (await (await get(alice.cookie)).json()) as {
      quests: { name: string; progress: number; status: string }[];
    };

    expect(result.quests.map(({ name, progress, status }) => [name, progress, status])).toEqual([
      ["Play 3 matches", 1, "IN_PROGRESS"],
      ["Win 1 match", 1, "COMPLETED"],
      ["Answer 10 questions correctly", 3, "IN_PROGRESS"],
    ]);
  });

  it("starts a new set exactly at the next UTC date", async () => {
    const { get, login, setNow } = setUp(new Date("2026-03-10T23:59:59.999Z"));
    const { cookie } = await login("alice");
    const before = (await (await get(cookie)).json()) as {
      validOn: string;
      quests: { id: string }[];
    };

    setNow("2026-03-11T00:00:00.000Z");
    const after = (await (await get(cookie)).json()) as typeof before;

    expect(before.validOn).toBe("2026-03-10");
    expect(after.validOn).toBe("2026-03-11");
    expect(after.quests.map((quest) => quest.id)).not.toEqual(
      before.quests.map((quest) => quest.id),
    );
  });
});
