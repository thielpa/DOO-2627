import { describe, expect, it } from "bun:test";
import { createApp } from "../src/http/app";
import { FinishedMatch, RankedScoring, RewardProgress } from "../src/domain";
import { inMemoryUseCases } from "./support/in-memory-repositories";

const now = new Date("2026-03-10T20:00:00.000Z");

function setUp() {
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

  async function completeWinQuest(playerId: string) {
    const daily = await context.useCases.getMyDailyQuest.execute(playerId);
    const view = daily.quests.find((quest) => quest.name === "Win 1 match");
    if (!view) throw new Error("daily win quest was not created");
    const quest = await context.dailyQuests.byIdForPlayer(view.id, playerId);
    if (!quest) throw new Error("daily win quest was not persisted");
    const progress = RewardProgress.start(crypto.randomUUID(), playerId, quest.id);
    progress.evaluate(
      quest,
      new FinishedMatch(
        "match-1",
        "COMPLETED",
        "EASY",
        new RankedScoring(),
        [playerId, "opponent"],
        { [playerId]: 1 },
        playerId,
        null,
        new Date("2026-03-10T18:00:00.000Z"),
      ),
    );
    progress.pullEvents();
    await context.rewardProgresses.save(progress);
    return quest.id;
  }

  async function claim(cookie: string, questId: string, extraHeaders: Record<string, string> = {}) {
    return app.request(`/api/quests/${questId}/claim`, {
      method: "POST",
      headers: { Cookie: cookie, Origin: "http://localhost", ...extraHeaders },
    });
  }

  return { app, claim, completeWinQuest, context, login };
}

describe("POST /api/quests/:id/claim", () => {
  it("requires a session", async () => {
    const { app } = setUp();

    const response = await app.request(
      "/api/quests/00000000-0000-4000-8000-000000000101/claim",
      { method: "POST", headers: { Origin: "http://localhost" } },
    );

    expect(response.status).toBe(401);
  });

  it("uses the session player, ignores X-Player-Id, and returns the awarded points", async () => {
    const { claim, completeWinQuest, context, login } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    const questId = await completeWinQuest(alice.identity.id);

    const response = await claim(alice.cookie, questId, { "X-Player-Id": bob.identity.id });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ questId, status: "CLAIMED", pointsAwarded: 30 });
    expect(context.scores.scores).toHaveLength(1);
    expect(context.scores.scores[0]).toMatchObject({
      playerId: alice.identity.id,
      matchId: null,
      points: 30,
      reason: "REWARD_CLAIMED",
    });
    const daily = await context.useCases.getMyDailyQuest.execute(alice.identity.id);
    expect(daily.quests.find((quest) => quest.id === questId)?.status).toBe("CLAIMED");
  });

  it("does not allow a different session player to claim another player's quest", async () => {
    const { claim, completeWinQuest, login } = setUp();
    const alice = await login("alice");
    const bob = await login("bob");
    const questId = await completeWinQuest(alice.identity.id);

    const response = await claim(bob.cookie, questId);

    expect(response.status).toBe(404);
  });
});
