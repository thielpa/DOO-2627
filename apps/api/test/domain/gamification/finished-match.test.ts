import { describe, expect, it } from "bun:test";
import { finishedMatch } from "../../support/gamification-fixtures";

describe("FinishedMatch.countsFor", () => {
  it("counts one match played, a win for the winner and the player's correct answers", () => {
    const match = finishedMatch({ correctAnswers: { alice: 3, bob: 1 }, winnerId: "alice" });

    expect(match.countsFor("alice")).toEqual({
      matchesPlayed: 1,
      matchesWon: 1,
      correctAnswers: 3,
    });
    expect(match.countsFor("bob")).toEqual({ matchesPlayed: 1, matchesWon: 0, correctAnswers: 1 });
  });
});
