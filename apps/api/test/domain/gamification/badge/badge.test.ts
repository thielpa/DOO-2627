import { describe, expect, it } from "bun:test";
import {
  AllOf,
  Badge,
  CorrectAnswers,
  NO_COUNTS,
  RewardProgress,
  WinMatches,
} from "../../../../src/domain";
import { finishedMatch } from "../../../support/gamification-fixtures";

const firstWin = new Badge("b1", "First win", "pi pi-trophy", new WinMatches(1));
const allrounder = new Badge(
  "b2",
  "Allrounder",
  "pi pi-star",
  new AllOf(new WinMatches(2), new CorrectAnswers(5)),
);

describe("Badge", () => {
  it("is a BADGE reward that applies to every match", () => {
    expect(firstWin.type).toBe("BADGE");
    expect(firstWin.appliesTo()).toBe(true);
  });

  it("is a BADGE also when loaded without its constructor, as the ORM does", () => {
    const loaded = Object.assign(Object.create(Badge.prototype) as Badge, { id: "b1" });
    expect(loaded.type).toBe("BADGE");
  });

  it("is completed by what its condition says", () => {
    expect(firstWin.isCompletedBy(NO_COUNTS)).toBe(false);
    expect(firstWin.isCompletedBy({ matchesPlayed: 1, matchesWon: 1, correctAnswers: 0 })).toBe(
      true,
    );
  });

  it("shows how close the player is", () => {
    expect(allrounder.progressOf({ matchesPlayed: 1, matchesWon: 1, correctAnswers: 1 })).toBe(0.2);
  });

  it("is earned only once, however many matches are won afterwards", () => {
    const progress = RewardProgress.start("p1", "alice", firstWin.id);

    progress.evaluate(firstWin, finishedMatch({ matchId: "m1" }));
    progress.evaluate(firstWin, finishedMatch({ matchId: "m2" }));
    progress.evaluate(firstWin, finishedMatch({ matchId: "m3" }));

    expect(progress.status).toBe("COMPLETED");
    expect(
      progress
        .pullEvents()
        .filter((event) => event.type === "RewardCompleted")
        .map((event) => [event.rewardName, event.matchId]),
    ).toEqual([
      ["First win", "m1"],
    ]);
  });

  it("collects its progress across several matches", () => {
    const progress = RewardProgress.start("p1", "alice", allrounder.id);

    // Alice wins twice, but with 3 + 1 = 4 correct answers: one short.
    progress.evaluate(allrounder, finishedMatch({ matchId: "m1" }));
    progress.evaluate(
      allrounder,
      finishedMatch({ matchId: "m2", correctAnswers: { alice: 1, bob: 0 } }),
    );
    expect(progress.status).toBe("IN_PROGRESS");
    expect(allrounder.progressOf(progress.counts)).toBe(0.8);

    // A lost match still adds its correct answers and completes the badge.
    progress.evaluate(
      allrounder,
      finishedMatch({ matchId: "m3", correctAnswers: { alice: 2, bob: 3 }, winnerId: "bob" }),
    );
    expect(progress.status).toBe("COMPLETED");
    expect(progress.counts).toEqual({ matchesPlayed: 3, matchesWon: 2, correctAnswers: 6 });
  });
});
