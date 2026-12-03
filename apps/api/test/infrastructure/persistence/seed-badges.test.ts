import { describe, expect, it } from "bun:test";
import { AllOf, AnyOf, CorrectAnswers, PlayMatches, WinMatches } from "../../../src/domain";
import { badgesToSeed } from "../../../src/infrastructure/persistence/seed-badges";

describe("badgesToSeed", () => {
  it("are the four badges of the sprint, each with its own fixed ID", () => {
    expect(badgesToSeed.map((badge) => [badge.name, badge.condition])).toEqual([
      ["First win", new WinMatches(1)],
      ["Quiz brain", new CorrectAnswers(20)],
      ["Allrounder", new AllOf(new WinMatches(5), new CorrectAnswers(50))],
      ["Busy or brilliant", new AnyOf(new PlayMatches(10), new CorrectAnswers(30))],
    ]);
    expect(new Set(badgesToSeed.map((badge) => badge.id)).size).toBe(4);
  });
});
