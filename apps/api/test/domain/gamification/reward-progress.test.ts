import { describe, expect, it } from "bun:test";
import { RewardProgress } from "../../../src/domain";
import {
  FakeReward,
  finishedAt,
  finishedMatch,
  playMatches,
  winMatches,
} from "../../support/gamification-fixtures";

const winTwice = winMatches(2);

describe("RewardProgress.evaluate", () => {
  it("adds what the reward says the match is worth", () => {
    const correctAnswers = new FakeReward("fake-reward", 10, (match, playerId) =>
      match.correctAnswersOf(playerId),
    );
    const progress = RewardProgress.start("p1", "bob", correctAnswers.id);

    progress.evaluate(correctAnswers, finishedMatch({ correctAnswers: { alice: 3, bob: 2 } }));

    expect(progress.progress).toBe(2);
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

    expect(progress.pullEvents().map((e) => e.matchId)).toEqual(["m1"]);
    expect(progress.progress).toBe(1);
  });

  it("does not count a match that expired before anyone played", () => {
    const playOnce = playMatches(1);
    const progress = RewardProgress.start("p1", "alice", playOnce.id);

    progress.evaluate(
      playOnce,
      finishedMatch({ endReason: "EXPIRED", correctAnswers: {}, winnerId: null }),
    );

    expect(progress.progress).toBe(0);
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
    expect(progress.progress).toBe(0);
  });

  it("ignores a match the reward gives nothing for", () => {
    const progress = RewardProgress.start("p1", "bob", winTwice.id);

    // Bob lost: a win reward gives him nothing for it.
    expect(progress.evaluate(winTwice, finishedMatch({ winnerId: "alice" }))).toBe(false);
    expect(progress.progress).toBe(0);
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
