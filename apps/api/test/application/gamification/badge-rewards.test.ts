import { describe, expect, it } from "bun:test";
import { BadgeRewardSource } from "../../../src/application/gamification/badge/badge-reward-source";
import { ScoreFinishedMatch } from "../../../src/application/gamification/score-finished-match";
import type { GamificationEvent, MatchCompleted } from "../../../src/domain";
import { InProcessEventDispatcher } from "../../../src/infrastructure/events/in-process-event-dispatcher";
import {
  ALLROUNDER_ID,
  badgesToSeed,
  FIRST_WIN_ID,
} from "../../../src/infrastructure/persistence/seed-badges";
import {
  InMemoryBadgeRepository,
  InMemoryRewardProgressRepository,
  InMemoryScoreRepository,
} from "../../support/in-memory-repositories";

const now = new Date("2026-01-01T12:00:00Z");

function matchCompleted(matchId: string, correctAnswers: number): MatchCompleted {
  return {
    eventId: crypto.randomUUID(),
    type: "MatchCompleted",
    version: 1,
    occurredAt: now,
    matchId,
    playerIds: ["alice", "bob"],
    scores: { alice: correctAnswers, bob: 0 },
    winnerId: "alice",
    difficulty: "EASY",
    scoringMode: "RANKED",
  };
}

function setUp() {
  const events = new InProcessEventDispatcher<GamificationEvent>();
  const raised: GamificationEvent[] = [];
  events.subscribe("RewardCompleted", (event) => {
    raised.push(event);
  });
  const progresses = new InMemoryRewardProgressRepository();
  const handler = new ScoreFinishedMatch(
    new InMemoryScoreRepository(),
    progresses,
    [new BadgeRewardSource(new InMemoryBadgeRepository([...badgesToSeed]))],
    events,
    () => now,
  );
  return { handler, progresses, raised };
}

describe("badges as rewards", () => {
  it("are all active", async () => {
    const source = new BadgeRewardSource(new InMemoryBadgeRepository([...badgesToSeed]));

    expect((await source.activeRewards()).map((reward) => reward.id)).toEqual(
      badgesToSeed.map((badge) => badge.id),
    );
  });

  it("are earned only once, with the match that completed them", async () => {
    const { handler, raised } = setUp();

    await handler.handle(matchCompleted("m1", 1));
    await handler.handle(matchCompleted("m2", 1));

    const firstWins = raised.filter(
      (event) => "rewardId" in event && event.rewardId === FIRST_WIN_ID,
    );
    expect(firstWins).toEqual([
      expect.objectContaining({ playerId: "alice", matchId: "m1", rewardName: "First win" }),
    ]);
  });

  it("keep their progress across several matches", async () => {
    const { handler, progresses, raised } = setUp();

    for (let i = 1; i <= 4; i++) await handler.handle(matchCompleted(`m${i}`, 12));
    const before = (await progresses.forPlayer("alice")).find((p) => p.rewardId === ALLROUNDER_ID);
    expect(before?.status).toBe("IN_PROGRESS");
    expect(before?.counts).toEqual({ matchesPlayed: 4, matchesWon: 4, correctAnswers: 48 });

    await handler.handle(matchCompleted("m5", 12));

    const names = raised.map((event) => event.rewardName);
    expect(names).toContain("Allrounder");
    expect(names.filter((name) => name === "Allrounder")).toHaveLength(1);
  });
});
