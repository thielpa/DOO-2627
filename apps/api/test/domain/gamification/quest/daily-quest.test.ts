import { describe, expect, it } from "bun:test";
import { DailyQuest } from "../../../../src/domain";
import { finishedAt, finishedMatch } from "../../../support/gamification-fixtures";

const quest = (id: string, type: "PLAY_MATCHES" | "WIN_MATCHES" | "CORRECT_ANSWERS") =>
  DailyQuest.create(id, type, "2026-01-01");

describe("DailyQuest", () => {
  it("applies only to matches finished on its UTC calendar date", () => {
    const dailyQuest = quest("quest-1", "PLAY_MATCHES");

    expect(
      dailyQuest.appliesTo(finishedMatch({ finishedAt: new Date("2026-01-01T23:59:59.999Z") })),
    ).toBe(true);
    expect(
      dailyQuest.appliesTo(
        finishedMatch({
          matchId: "next-day",
          finishedAt: new Date("2026-01-02T00:00:00.000Z"),
        }),
      ),
    ).toBe(false);
  });

  it("rejects an invalid validOn date", () => {
    expect(() => DailyQuest.create("quest-1", "PLAY_MATCHES", "2026-02-30")).toThrow(
      "Daily quest date must be a valid UTC date",
    );
  });

  it("rejects a match with an invalid finishedAt date", () => {
    const dailyQuest = quest("quest-1", "PLAY_MATCHES");

    expect(dailyQuest.validOn).toBe("2026-01-01");
    expect(() => dailyQuest.appliesTo(finishedMatch({ finishedAt: new Date(Number.NaN) }))).toThrow(
      "Finished match time must be a valid date",
    );
  });

  it("measures only matches played toward the play quest", () => {
    const dailyQuest = quest("play", "PLAY_MATCHES");

    expect(dailyQuest.isCompletedBy({ matchesPlayed: 3, matchesWon: 0, correctAnswers: 0 })).toBe(
      true,
    );
    expect(
      dailyQuest.isCompletedBy({ matchesPlayed: 2, matchesWon: 100, correctAnswers: 100 }),
    ).toBe(false);
    expect(dailyQuest.target).toBe(3);
    expect(dailyQuest.rewardPoints).toBe(50);
  });

  it("measures only wins toward the win quest", () => {
    const dailyQuest = quest("win", "WIN_MATCHES");

    expect(dailyQuest.isCompletedBy({ matchesPlayed: 100, matchesWon: 1, correctAnswers: 0 })).toBe(
      true,
    );
    expect(
      dailyQuest.isCompletedBy({ matchesPlayed: 100, matchesWon: 0, correctAnswers: 100 }),
    ).toBe(false);
    expect(dailyQuest.target).toBe(1);
    expect(dailyQuest.rewardPoints).toBe(30);
  });

  it("measures only correct answers toward the correct answers quest", () => {
    const dailyQuest = quest("correct", "CORRECT_ANSWERS");

    expect(dailyQuest.isCompletedBy({ matchesPlayed: 0, matchesWon: 0, correctAnswers: 10 })).toBe(
      true,
    );
    expect(
      dailyQuest.isCompletedBy({ matchesPlayed: 100, matchesWon: 100, correctAnswers: 9 }),
    ).toBe(false);
    expect(dailyQuest.target).toBe(10);
    expect(dailyQuest.rewardPoints).toBe(40);
  });

  it("implements the existing Reward contract", () => {
    const dailyQuest = quest("quest-1", "CORRECT_ANSWERS");
    expect(dailyQuest.type).toBe("DAILY_QUEST");
    expect(dailyQuest.name).toBe("Answer 10 questions correctly");
    expect(dailyQuest.appliesTo(finishedMatch({ finishedAt }))).toBe(true);
  });
});
