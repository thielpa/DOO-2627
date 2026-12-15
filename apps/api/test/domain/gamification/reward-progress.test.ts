import { describe, expect, it } from "bun:test";
import { NO_COUNTS, RewardProgress } from "../../../src/domain";
import { DailyQuest } from "../../../src/domain/gamification/quest/daily-quest";
import {
  FakeReward,
  finishedAt,
  finishedMatch,
  playMatches,
  winMatches,
} from "../../support/gamification-fixtures";

const winTwice = winMatches(2);

describe("RewardProgress.evaluate", () => {
  it("adds what the match is worth to the player's counts", () => {
    const correctAnswers = new FakeReward("fake-reward", (counts) => counts.correctAnswers >= 10);
    const progress = RewardProgress.start("p1", "bob", correctAnswers.id);

    progress.evaluate(correctAnswers, finishedMatch({ correctAnswers: { alice: 3, bob: 2 } }));
    progress.evaluate(
      correctAnswers,
      finishedMatch({ matchId: "m2", correctAnswers: { alice: 1, bob: 3 }, winnerId: "bob" }),
    );

    expect(progress.counts).toEqual({ matchesPlayed: 2, matchesWon: 1, correctAnswers: 5 });
    expect(progress.status).toBe("IN_PROGRESS");
    expect(progress.pullEvents()).toEqual([]);
  });

  it("completes the reward once its target is reached and raises RewardCompleted", () => {
    const progress = RewardProgress.start("p1", "alice", winTwice.id);

    progress.evaluate(winTwice, finishedMatch({ matchId: "m1" }));
    expect(progress.status).toBe("IN_PROGRESS");
    progress.evaluate(winTwice, finishedMatch({ matchId: "m2" }));

    expect(progress.status).toBe("COMPLETED");
    expect(progress.completedAt).toEqual(finishedAt);
    expect(progress.pullEvents()).toEqual([
      {
        eventId: expect.any(String),
        type: "RewardCompleted",
        version: 1,
        occurredAt: finishedAt,
        rewardId: "fake-reward",
        rewardType: "BADGE",
        rewardName: "Fake reward",
        playerId: "alice",
        matchId: "m2",
      },
    ]);
  });

  it("raises RewardCompleted only once and stops counting after completion", () => {
    const winOnce = winMatches(1);
    const progress = RewardProgress.start("p1", "alice", winOnce.id);

    progress.evaluate(winOnce, finishedMatch({ matchId: "m1" }));
    progress.evaluate(winOnce, finishedMatch({ matchId: "m2" }));

    expect(
      progress
        .pullEvents()
        .filter((event) => event.type === "RewardCompleted")
        .map((event) => event.matchId),
    ).toEqual(["m1"]);
    expect(progress.counts.matchesWon).toBe(1);
  });

  it("does not count a match that expired before anyone played", () => {
    const playOnce = playMatches(1);
    const progress = RewardProgress.start("p1", "alice", playOnce.id);

    progress.evaluate(
      playOnce,
      finishedMatch({ endReason: "EXPIRED", correctAnswers: {}, winnerId: null }),
    );

    expect(progress.counts).toEqual(NO_COUNTS);
    expect(progress.status).toBe("IN_PROGRESS");
  });

  it("gives the player who missed the deadline nothing towards the reward", () => {
    const playOnce = playMatches(1);
    const progress = RewardProgress.start("p1", "bob", playOnce.id);

    // Bob answered two questions correctly, then let the deadline pass.
    const changed = progress.evaluate(
      playOnce,
      finishedMatch({
        endReason: "EXPIRED",
        correctAnswers: { alice: 3, bob: 2 },
        winnerId: "alice",
      }),
    );

    expect(changed).toBe(false);
    expect(progress.counts).toEqual(NO_COUNTS);
  });

  it("counts a lost match as played, but does not complete a win reward", () => {
    const progress = RewardProgress.start("p1", "bob", winTwice.id);

    expect(progress.evaluate(winTwice, finishedMatch({ winnerId: "alice" }))).toBe(true);
    expect(progress.counts).toEqual({ matchesPlayed: 1, matchesWon: 0, correctAnswers: 1 });
    expect(progress.status).toBe("IN_PROGRESS");
  });

  it("ignores a match the reward does not apply to", () => {
    const never = new FakeReward(
      "never",
      () => true,
      () => false,
    );
    const progress = RewardProgress.start("p1", "alice", never.id);

    expect(progress.evaluate(never, finishedMatch())).toBe(false);
    expect(progress.counts).toEqual(NO_COUNTS);
    expect(progress.status).toBe("IN_PROGRESS");
  });

  it("tells whether the progress changed", () => {
    const winOnce = winMatches(1);
    const progress = RewardProgress.start("p1", "alice", winOnce.id);

    expect(progress.evaluate(winOnce, finishedMatch({ matchId: "m1" }))).toBe(true);
    // Completed already: later matches change nothing.
    expect(progress.evaluate(winOnce, finishedMatch({ matchId: "m2" }))).toBe(false);
  });
});

describe("RewardProgress.claim", () => {
  it("claims a completed quest once and raises RewardClaimed", () => {
    const quest = DailyQuest.create("quest-1", "WIN_MATCHES", "2026-01-01");
    const progress = RewardProgress.start("progress-1", "alice", quest.id);
    progress.evaluate(quest, finishedMatch());
    progress.pullEvents();
    const claimedAt = new Date("2026-01-01T13:00:00.000Z");

    progress.claim(quest, claimedAt);

    expect(progress.status).toBe("CLAIMED");
    expect(progress.claimedAt).toEqual(claimedAt);
    expect(progress.pullEvents()).toEqual([
      {
        eventId: expect.any(String),
        type: "RewardClaimed",
        version: 1,
        occurredAt: claimedAt,
        rewardId: quest.id,
        rewardType: "DAILY_QUEST",
        rewardName: "Win 1 match",
        playerId: "alice",
        pointsAwarded: 30,
      },
    ]);
    expect(() => progress.claim(quest, claimedAt)).toThrow(
      "Only a completed, unclaimed quest can be claimed",
    );
  });

  it("rejects claims before completion and for a different quest", () => {
    const quest = DailyQuest.create("quest-1", "WIN_MATCHES", "2026-01-01");
    const progress = RewardProgress.start("progress-1", "alice", quest.id);

    expect(() => progress.claim(quest, finishedAt)).toThrow(
      "Only a completed, unclaimed quest can be claimed",
    );
    progress.evaluate(quest, finishedMatch());
    progress.pullEvents();
    expect(() =>
      progress.claim(DailyQuest.create("quest-2", "WIN_MATCHES", "2026-01-01"), finishedAt),
    ).toThrow("Reward progress does not belong to this daily quest");
  });
});
