import { describe, expect, it } from "bun:test";
import {
  AllOf,
  AnyOf,
  CorrectAnswers,
  DomainError,
  NO_COUNTS,
  PlayMatches,
  type RewardCounts,
  WinMatches,
} from "../../../../src/domain";

const counts = (overrides: Partial<RewardCounts> = {}): RewardCounts => ({
  ...NO_COUNTS,
  ...overrides,
});

describe("single conditions", () => {
  it("WinMatches looks at the matches won", () => {
    const condition = new WinMatches(2);

    expect(condition.isSatisfiedBy(counts({ matchesWon: 1, matchesPlayed: 9 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ matchesWon: 2 }))).toBe(true);
    expect(condition.progress(counts({ matchesWon: 1 }))).toBe(0.5);
  });

  it("CorrectAnswers looks at the correct answers", () => {
    const condition = new CorrectAnswers(20);

    expect(condition.isSatisfiedBy(counts({ correctAnswers: 19 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ correctAnswers: 20 }))).toBe(true);
    expect(condition.progress(counts({ correctAnswers: 5 }))).toBe(0.25);
  });

  it("PlayMatches looks at the matches played", () => {
    const condition = new PlayMatches(4);

    expect(condition.isSatisfiedBy(counts({ matchesPlayed: 3, matchesWon: 3 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ matchesPlayed: 4 }))).toBe(true);
    expect(condition.progress(counts({ matchesPlayed: 1 }))).toBe(0.25);
  });

  it("reports no progress at zero and never more than complete", () => {
    const condition = new WinMatches(3);

    expect(condition.progress(NO_COUNTS)).toBe(0);
    expect(condition.progress(counts({ matchesWon: 7 }))).toBe(1);
  });

  it("needs a whole number of at least 1", () => {
    for (const n of [0, -1, 1.5, Number.NaN]) {
      expect(() => new WinMatches(n)).toThrow(DomainError);
    }
  });
});

describe("AllOf", () => {
  const condition = new AllOf(new WinMatches(5), new CorrectAnswers(50));

  it("is satisfied only when every child is", () => {
    expect(condition.isSatisfiedBy(counts({ matchesWon: 5, correctAnswers: 49 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ matchesWon: 4, correctAnswers: 50 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ matchesWon: 5, correctAnswers: 50 }))).toBe(true);
  });

  it("shows the progress of the child furthest behind", () => {
    // 4 of 5 wins (0.8), 10 of 50 answers (0.2)
    expect(condition.progress(counts({ matchesWon: 4, correctAnswers: 10 }))).toBe(0.2);
    expect(condition.progress(counts({ matchesWon: 5, correctAnswers: 50 }))).toBe(1);
  });

  it("needs a child", () => {
    expect(() => new AllOf()).toThrow(DomainError);
  });
});

describe("AnyOf", () => {
  const condition = new AnyOf(new PlayMatches(10), new CorrectAnswers(30));

  it("is satisfied when some child is", () => {
    expect(condition.isSatisfiedBy(counts({ matchesPlayed: 9, correctAnswers: 29 }))).toBe(false);
    expect(condition.isSatisfiedBy(counts({ matchesPlayed: 10 }))).toBe(true);
    expect(condition.isSatisfiedBy(counts({ correctAnswers: 30 }))).toBe(true);
  });

  it("shows the progress of the child furthest ahead", () => {
    // 5 of 10 matches (0.5), 3 of 30 answers (0.1)
    expect(condition.progress(counts({ matchesPlayed: 5, correctAnswers: 3 }))).toBe(0.5);
  });

  it("needs a child", () => {
    expect(() => new AnyOf()).toThrow(DomainError);
  });
});

describe("composites of composites", () => {
  it("are checked like a single condition", () => {
    const condition = new AnyOf(
      new WinMatches(10),
      new AllOf(new PlayMatches(2), new WinMatches(1)),
    );

    expect(condition.isSatisfiedBy(counts({ matchesPlayed: 2, matchesWon: 1 }))).toBe(true);
    expect(condition.progress(counts({ matchesPlayed: 1, matchesWon: 1 }))).toBe(0.5);
  });
});

describe("describe", () => {
  it("reads like a goal", () => {
    expect(new WinMatches(1).describe()).toBe("Win 1 match");
    expect(new CorrectAnswers(20).describe()).toBe("Answer 20 questions correctly");
    expect(new AllOf(new WinMatches(5), new CorrectAnswers(50)).describe()).toBe(
      "Win 5 matches and Answer 50 questions correctly",
    );
    expect(new AnyOf(new PlayMatches(10), new CorrectAnswers(30)).describe()).toBe(
      "Play 10 matches or Answer 30 questions correctly",
    );
  });
});
