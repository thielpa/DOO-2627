import { describe, expect, it } from "bun:test";
import { DomainError, FriendChallenge } from "../../src/domain";

const createdAt = new Date("2026-11-15T12:00:00Z");

describe("FriendChallenge", () => {
  it("creates a pending challenge with no response timestamp", () => {
    const challenge = FriendChallenge.create("challenge-1", "player-a", "player-b", createdAt);

    expect(challenge.status).toBe("PENDING");
    expect(challenge.createdAt).toBe(createdAt);
    expect(challenge.respondedAt).toBeNull();
  });

  it("rejects invalid IDs, players, self-challenges, and creation dates", () => {
    expect(() => FriendChallenge.create("", "player-a", "player-b", createdAt)).toThrow(
      DomainError,
    );
    expect(() => FriendChallenge.create("c1", "", "player-b", createdAt)).toThrow(DomainError);
    expect(() => FriendChallenge.create("c1", "player-a", "", createdAt)).toThrow(DomainError);
    expect(() => FriendChallenge.create("c1", "player-a", "player-a", createdAt)).toThrow(
      DomainError,
    );
    expect(() => FriendChallenge.create("c1", "player-a", "player-b", new Date(NaN))).toThrow(
      DomainError,
    );
  });

  it("allows only the invited Player to accept a pending challenge once", () => {
    const challenge = FriendChallenge.create("c1", "player-a", "player-b", createdAt);
    const respondedAt = new Date("2026-11-15T12:05:00Z");

    expect(() => challenge.accept("player-a", respondedAt)).toThrow(
      "Only the invited Player may accept this challenge",
    );
    challenge.accept("player-b", respondedAt);

    expect(challenge.status).toBe("ACCEPTED");
    expect(challenge.respondedAt).toBe(respondedAt);
    expect(() => challenge.decline("player-b", respondedAt)).toThrow(
      "Challenge has already been resolved",
    );
  });

  it("allows only the invited Player to decline and rejects earlier response times", () => {
    const challenge = FriendChallenge.create("c1", "player-a", "player-b", createdAt);

    expect(() => challenge.decline("player-a", new Date("2026-11-15T12:05:00Z"))).toThrow(
      "Only the invited Player may decline this challenge",
    );
    expect(() => challenge.decline("player-b", new Date(createdAt.getTime() - 1))).toThrow(
      "Challenge response time must be valid and not precede creation",
    );
    challenge.decline("player-b", new Date("2026-11-15T12:05:00Z"));

    expect(challenge.status).toBe("DECLINED");
    expect(challenge.respondedAt).not.toBeNull();
    expect(() => challenge.decline("player-b", new Date("2026-11-15T12:06:00Z"))).toThrow(
      "Challenge has already been resolved",
    );
  });

  it("checks resolved state before responder authorization", () => {
    const challenge = FriendChallenge.create("c1", "player-a", "player-b", createdAt);
    challenge.accept("player-b", new Date("2026-11-15T12:05:00Z"));

    expect(() => challenge.decline("player-a", new Date("2026-11-15T12:06:00Z"))).toThrow(
      "Challenge has already been resolved",
    );
  });

  it("rejects an invalid response timestamp", () => {
    const challenge = FriendChallenge.create("c1", "player-a", "player-b", createdAt);

    expect(() => challenge.accept("player-b", new Date(NaN))).toThrow(DomainError);
  });
});
