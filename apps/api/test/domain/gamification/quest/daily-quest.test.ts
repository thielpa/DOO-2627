import { describe, expect, it } from "bun:test";
import {
  CorrectAnswersQuest,
  type DailyQuest,
  PlayMatchesQuest,
  WinMatchesQuest,
} from "../../../../src/domain";
import { finishedAt, finishedMatch } from "../../../support/gamification-fixtures";

describe("DailyQuest", () => {
  it("applies only to matches finished on its UTC calendar date", () => {
    const quest = PlayMatchesQuest.create("quest-1", "2026-01-01");

    expect(
      quest.appliesTo(
        finishedMatch({ finishedAt: new Date("2026-01-01T23:59:59.999Z") }),
      ),
    ).toBe(true);
    expect(
      quest.appliesTo(
        finishedMatch({
          matchId: "next-day",
          finishedAt: new Date("2026-01-02T00:00:00.000Z"),
        }),
      ),
    ).toBe(false);
  });

  it("rejects an invalid validOn date", () => {
    expect(() => PlayMatchesQuest.create("quest-1", "2026-02-30")).toThrow(
      "Daily quest date must be a valid UTC date",
    );
  });

  it("rejects a match with an invalid finishedAt date", () => {
    const quest = PlayMatchesQuest.create("quest-1", "2026-01-01");

    expect(quest.validOn).toBe("2026-01-01");
    expect(() => quest.appliesTo(finishedMatch({ finishedAt: new Date(Number.NaN) }))).toThrow(
      "Finished match time must be a valid date",
    );
  });

  it("measures only matches played toward the play quest", () => {
    const quest = PlayMatchesQuest.create("play", "2026-01-01");

    expect(quest.isCompletedBy({ matchesPlayed: 3, matchesWon: 0, correctAnswers: 0 })).toBe(true);
    expect(quest.isCompletedBy({ matchesPlayed: 2, matchesWon: 100, correctAnswers: 100 })).toBe(
      false,
    );
    expect(PlayMatchesQuest.create("play", "2026-01-01").target).toBe(3);
    expect(PlayMatchesQuest.create("play", "2026-01-01").rewardPoints).toBe(50);
  });

  it("measures only wins toward the win quest", () => {
    const quest = WinMatchesQuest.create("win", "2026-01-01");

    expect(quest.isCompletedBy({ matchesPlayed: 100, matchesWon: 1, correctAnswers: 0 })).toBe(
      true,
    );
    expect(quest.isCompletedBy({ matchesPlayed: 100, matchesWon: 0, correctAnswers: 100 })).toBe(
      false,
    );
    expect(quest.target).toBe(1);
    expect(WinMatchesQuest.create("win", "2026-01-01").rewardPoints).toBe(30);
  });

  it("measures only correct answers toward the correct answers quest", () => {
    const quest = CorrectAnswersQuest.create("correct", "2026-01-01");

    expect(quest.isCompletedBy({ matchesPlayed: 0, matchesWon: 0, correctAnswers: 10 })).toBe(true);
    expect(quest.isCompletedBy({ matchesPlayed: 100, matchesWon: 100, correctAnswers: 9 })).toBe(
      false,
    );
    expect(quest.target).toBe(10);
    expect(CorrectAnswersQuest.create("correct", "2026-01-01").rewardPoints).toBe(40);
  });

  it("implements the existing Reward contract", () => {
    const quest: DailyQuest = CorrectAnswersQuest.create("quest-1", "2026-01-01");
    expect(quest.type).toBe("DAILY_QUEST");
    expect(quest.name).toBe("Answer 10 questions correctly");
    expect(quest.appliesTo(finishedMatch({ finishedAt }))).toBe(true);
  });
});
