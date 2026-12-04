import { describe, expect, it } from "bun:test";
import { DomainError, Score } from "../../../src/domain";
import { InMemoryScoreRepository } from "../../support/in-memory-repositories";

describe("Score", () => {
  it("represents a claimed reward without a match ID", () => {
    const score = new Score(
      "score-1",
      "player-1",
      null,
      50,
      "REWARD_CLAIMED",
      new Date("2026-12-04T12:00:00.000Z"),
    );

    expect(score.matchId).toBeNull();
    expect(score.reason).toBe("REWARD_CLAIMED");
    expect(score.points).toBe(50);
  });

  it("accepts match-related scores only with a match ID", () => {
    for (const reason of ["MATCH_COMPLETED", "MATCH_EXPIRED"] as const) {
      const score = new Score(
        `score-${reason}`,
        "player-1",
        "match-1",
        50,
        reason,
        new Date("2026-12-04T12:00:00.000Z"),
      );

      expect(score.matchId).toBe("match-1");
      expect(score.reason).toBe(reason);
    }
  });

  it("rejects a claimed reward that references a match", () => {
    expect(
      () =>
        new Score(
          "score-1",
          "player-1",
          "match-1",
          50,
          "REWARD_CLAIMED",
          new Date("2026-12-04T12:00:00.000Z"),
        ),
    ).toThrow(DomainError);
  });

  it("rejects match-related scores without a match ID", () => {
    for (const reason of ["MATCH_COMPLETED", "MATCH_EXPIRED"] as const) {
      expect(
        () =>
          new Score(
            `score-${reason}`,
            "player-1",
            null,
            50,
            reason,
            new Date("2026-12-04T12:00:00.000Z"),
          ),
      ).toThrow(DomainError);
    }
  });

  it("allows multiple reward scores with null match IDs like PostgreSQL", async () => {
    const scores = new InMemoryScoreRepository();
    const at = new Date("2026-12-04T12:00:00.000Z");

    await scores.save(new Score("score-1", "player-1", null, 50, "REWARD_CLAIMED", at));
    await scores.save(new Score("score-2", "player-1", null, 30, "REWARD_CLAIMED", at));

    expect(await scores.totalPointsOf("player-1")).toBe(80);
  });
});
