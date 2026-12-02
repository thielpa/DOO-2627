import { describe, expect, it } from "bun:test";
import {
  FinishedMatch,
  FriendlyScoring,
  type MatchCompleted,
  POINTS_PER_CORRECT_ANSWER,
  RankedScoring,
  WIN_BONUS,
} from "../../../src/domain";
import { finishedMatch } from "../../support/gamification-fixtures";

describe("RankedScoring", () => {
  const scoring = new RankedScoring();

  it("gives points per correct answer and the win bonus to the winner", () => {
    const match = finishedMatch({ correctAnswers: { alice: 3, bob: 1 }, winnerId: "alice" });

    expect(scoring.pointsFor(match, "alice")).toBe(3 * 5 + WIN_BONUS);
    expect(scoring.pointsFor(match, "bob")).toBe(1 * 5);
  });

  it.each([
    ["EASY", 5],
    ["MEDIUM", 10],
    ["HARD", 20],
  ] as const)("gives %s answers %i points each", (difficulty, points) => {
    const match = finishedMatch({ difficulty, correctAnswers: { alice: 2, bob: 2 } });

    expect(POINTS_PER_CORRECT_ANSWER[difficulty]).toBe(points);
    expect(scoring.pointsFor(match, "bob")).toBe(2 * points);
  });

  it("gives no win bonus on a draw", () => {
    const match = finishedMatch({ correctAnswers: { alice: 2, bob: 2 }, winnerId: null });

    expect(scoring.pointsFor(match, "alice")).toBe(10);
    expect(scoring.pointsFor(match, "bob")).toBe(10);
  });

  it("gives the winner of an expired match the win bonus only", () => {
    const match = finishedMatch({
      endReason: "EXPIRED",
      correctAnswers: { alice: 3, bob: 2 },
      winnerId: "alice",
    });

    expect(scoring.pointsFor(match, "alice")).toBe(WIN_BONUS);
    expect(scoring.pointsFor(match, "bob")).toBe(0);
  });

  it("gives nobody points when the match expired before anyone played", () => {
    const match = finishedMatch({
      endReason: "EXPIRED",
      correctAnswers: { alice: 0, bob: 0 },
      winnerId: null,
    });

    expect(scoring.pointsFor(match, "alice")).toBe(0);
    expect(scoring.pointsFor(match, "bob")).toBe(0);
  });
});

describe("FriendlyScoring", () => {
  const scoring = new FriendlyScoring();

  it("gives points per correct answer, but no win bonus", () => {
    const match = finishedMatch({ correctAnswers: { alice: 3, bob: 1 }, winnerId: "alice" });

    expect(scoring.pointsFor(match, "alice")).toBe(3 * 5);
    expect(scoring.pointsFor(match, "bob")).toBe(1 * 5);
  });

  it("gives nothing for an expired match, not even to the winner", () => {
    const match = finishedMatch({ endReason: "EXPIRED", winnerId: "alice" });

    expect(scoring.pointsFor(match, "alice")).toBe(0);
    expect(scoring.pointsFor(match, "bob")).toBe(0);
  });
});

describe("FinishedMatch as the context", () => {
  it("delegates its points to the strategy it is created with", () => {
    const event: MatchCompleted = {
      eventId: "e1",
      type: "MatchCompleted",
      version: 1,
      occurredAt: new Date(),
      matchId: "m1",
      playerIds: ["alice", "bob"],
      scores: { alice: 3, bob: 1 },
      winnerId: "alice",
      difficulty: "EASY",
      scoringMode: "RANKED",
    };
    const byNameLength = { pointsFor: (_: FinishedMatch, playerId: string) => playerId.length };

    expect(FinishedMatch.from(event, byNameLength).pointsFor("alice")).toBe(5);
    expect(FinishedMatch.from(event, new FriendlyScoring()).pointsFor("alice")).toBe(3 * 5);
  });
});
