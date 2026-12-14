import { describe, expect, it } from "bun:test";
import { ScoreFinishedMatch } from "../../../src/application/gamification/score-finished-match";
import {
  type GamificationEvent,
  type MatchCompleted,
  type MatchExpired,
  type Reward,
  WIN_BONUS,
} from "../../../src/domain";
import { InProcessEventDispatcher } from "../../../src/infrastructure/events/in-process-event-dispatcher";
import { playMatches, winMatches } from "../../support/gamification-fixtures";
import {
  InMemoryRewardProgressRepository,
  InMemoryScoreRepository,
} from "../../support/in-memory-repositories";

const now = new Date("2026-01-01T12:00:00Z");

function matchCompleted(matchId: string, overrides: Partial<MatchCompleted> = {}): MatchCompleted {
  return {
    eventId: crypto.randomUUID(),
    type: "MatchCompleted",
    version: 1,
    occurredAt: now,
    matchId,
    playerIds: ["alice", "bob"],
    scores: { alice: 6, bob: 2 },
    winnerId: "alice",
    difficulty: "MEDIUM",
    scoringMode: "RANKED",
    ...overrides,
  };
}

function setUp(rewards: Reward[] = []) {
  const scores = new InMemoryScoreRepository();
  const events = new InProcessEventDispatcher<GamificationEvent>();
  const raised: GamificationEvent[] = [];
  events.subscribe("RewardCompleted", (event) => {
    raised.push(event);
  });
  const progresses = new InMemoryRewardProgressRepository();
  const handler = new ScoreFinishedMatch(
    scores,
    progresses,
    [{ activeRewards: async () => rewards }],
    events,
    () => now,
  );
  return { scores, progresses, handler, raised };
}

describe("ScoreFinishedMatch", () => {
  it("saves a score per player", async () => {
    const { scores, handler } = setUp();

    await handler.handle(matchCompleted("m1"));

    expect(
      scores.scores.map(({ playerId, matchId, points, reason, calculatedAt }) => ({
        playerId,
        matchId,
        points,
        reason,
        calculatedAt,
      })),
    ).toEqual([
      {
        playerId: "alice",
        matchId: "m1",
        points: 6 * 10 + WIN_BONUS,
        reason: "MATCH_COMPLETED",
        calculatedAt: now,
      },
      {
        playerId: "bob",
        matchId: "m1",
        points: 2 * 10,
        reason: "MATCH_COMPLETED",
        calculatedAt: now,
      },
    ]);
  });

  it("evaluates reward applicability at match finish time while keeping handler time for scores", async () => {
    const finishedAt = new Date("2026-01-02T00:00:00.000Z");
    let rewardEvaluationTime: Date | undefined;
    const scores = new InMemoryScoreRepository();
    const progresses = new InMemoryRewardProgressRepository();
    const handler = new ScoreFinishedMatch(
      scores,
      progresses,
      [
        {
          activeRewards: async (time) => {
            rewardEvaluationTime = time;
            return [];
          },
        },
      ],
      new InProcessEventDispatcher<GamificationEvent>(),
      () => now,
    );

    await handler.handle(matchCompleted("m1", { occurredAt: finishedAt }));

    expect(rewardEvaluationTime).toBe(finishedAt);
    expect(scores.scores.every((score) => score.calculatedAt === now)).toBe(true);
  });

  it("loads reward instances separately for each match participant", async () => {
    const seenPlayerIds: string[] = [];
    const scores = new InMemoryScoreRepository();
    const progresses = new InMemoryRewardProgressRepository();
    const handler = new ScoreFinishedMatch(
      scores,
      progresses,
      [
        {
          activeRewards: async (_time, playerId) => {
            if (playerId) seenPlayerIds.push(playerId);
            return playerId === "alice" ? [winMatches(1, "alice-only-quest")] : [];
          },
        },
      ],
      new InProcessEventDispatcher<GamificationEvent>(),
      () => now,
    );

    await handler.handle(matchCompleted("m1"));

    expect(seenPlayerIds).toEqual(["alice", "bob"]);
    expect((await progresses.forPlayer("alice")).map((progress) => progress.rewardId)).toContain(
      "alice-only-quest",
    );
    expect(await progresses.forPlayer("bob")).toEqual([]);
  });

  it("scores a friendly match without the win bonus", async () => {
    const { scores, handler } = setUp();

    await handler.handle(matchCompleted("m1", { scoringMode: "FRIENDLY" }));

    expect(await scores.totalPointsOf("alice")).toBe(6 * 10);
    expect(await scores.totalPointsOf("bob")).toBe(2 * 10);
  });

  it("scores an expired match by forfeit, also when nobody gets points", async () => {
    const { scores, handler } = setUp();
    const expired: MatchExpired = {
      ...matchCompleted("m1"),
      type: "MatchExpired",
      scores: { alice: 0, bob: 0 },
      missedByPlayerId: "alice",
      winnerId: null,
    };

    await handler.handle(expired);
    await handler.handle(expired);

    // Zero-point scores are kept: they show the match was handled.
    expect(scores.scores.map((s) => [s.playerId, s.points, s.reason])).toEqual([
      ["alice", 0, "MATCH_EXPIRED"],
      ["bob", 0, "MATCH_EXPIRED"],
    ]);
  });

  it("gives points only once when the same event is handled twice", async () => {
    const winOnce = winMatches(1);
    const { scores, handler, raised } = setUp([winOnce]);
    const event = matchCompleted("m1");

    await handler.handle(event);
    await handler.handle(event);

    expect(scores.scores).toHaveLength(2);
    expect(await scores.totalPointsOf("alice")).toBe(6 * 10 + WIN_BONUS);
    expect(raised).toHaveLength(1);
  });

  it("adds up a player's points over all matches", async () => {
    const { scores, handler } = setUp();

    await handler.handle(matchCompleted("m1"));
    await handler.handle(matchCompleted("m2", { winnerId: "bob", scores: { alice: 1, bob: 3 } }));

    expect(await scores.totalPointsOf("alice")).toBe(6 * 10 + WIN_BONUS + 1 * 10);
    expect(await scores.totalPointsOf("carol")).toBe(0);
  });

  it("evaluates every active reward and dispatches RewardCompleted for the player who met it", async () => {
    const winTwice = winMatches(2, "win-twice");
    const { handler, raised } = setUp([winTwice]);

    await handler.handle(matchCompleted("m1"));
    expect(raised).toEqual([]);
    await handler.handle(matchCompleted("m2"));

    expect(raised).toEqual([
      expect.objectContaining({
        type: "RewardCompleted",
        rewardId: "win-twice",
        playerId: "alice",
        matchId: "m2",
      }),
    ]);
  });

  it("counts only matches finished after a reward became active", async () => {
    const rewards: Reward[] = [];
    const { handler, raised } = setUp(rewards);
    await handler.handle(matchCompleted("m1"));

    rewards.push(winMatches(2));
    await handler.handle(matchCompleted("m2"));
    expect(raised).toEqual([]);
    await handler.handle(matchCompleted("m3"));

    expect(
      raised.filter((event) => event.type === "RewardCompleted").map((event) => event.matchId),
    ).toEqual(["m3"]);
  });

  it("locks both players in a fixed order before reading their progress", async () => {
    const { handler, progresses } = setUp([winMatches(2)]);

    await handler.handle(matchCompleted("m1", { playerIds: ["bob", "alice"] }));

    expect(progresses.lockedPlayerIds).toEqual(["alice", "bob"]);
  });

  it("saves only the progress that changed, in one go", async () => {
    const winOnce = winMatches(1, "win-once");
    const playTwice = playMatches(2, "play-twice");
    const { handler, progresses } = setUp([winOnce, playTwice]);

    await handler.handle(matchCompleted("m1"));
    // Alice's win-once is completed now and does not change any more.
    await handler.handle(matchCompleted("m2", { winnerId: "bob", scores: { alice: 0, bob: 1 } }));
    // Nobody played: nothing changes.
    await handler.handle({
      ...matchCompleted("m3"),
      type: "MatchExpired",
      scores: { alice: 0, bob: 0 },
      missedByPlayerId: "alice",
      winnerId: null,
    });

    // m1: both players' play-twice and win-once (bob lost, but still played).
    // m2: both players' play-twice and bob's win-once; alice's completed win-once is left out.
    // m3: nothing to save.
    expect(progresses.savedBatchSizes).toEqual([4, 3, 0]);
  });
});
