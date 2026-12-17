import { describe, expect, it } from "bun:test";
import { DomainError, Player, USERNAME_MAX_LENGTH } from "../../src/domain";

describe("Player", () => {
  it("creates a player with an ID, username, and password hash", () => {
    const player = Player.create("player-1", "alice", "argon-hash", "DE");

    expect(player.id).toBe("player-1");
    expect(player.username).toBe("alice");
    expect(player.passwordHash).toBe("argon-hash");
  });

  it("keeps the language it is created with until the player chooses another", () => {
    const player = Player.create("player-1", "alice", "argon-hash", "DE");
    expect(player.activeLanguage).toBe("DE");

    player.chooseLanguage("EN");

    expect(player.activeLanguage).toBe("EN");
    player.chooseLanguage("DE");
    expect(player.activeLanguage).toBe("DE");
  });

  it("rejects an empty ID", () => {
    expect(() => Player.create("", "alice", "argon-hash", "DE")).toThrow(DomainError);
  });

  it("rejects an empty username", () => {
    expect(() => Player.create("player-1", "", "argon-hash", "DE")).toThrow(DomainError);
  });

  it("rejects blank, padded and too long usernames", () => {
    for (const username of ["   ", " alice", "alice ", "a".repeat(USERNAME_MAX_LENGTH + 1)]) {
      expect(() => Player.create("player-1", username, "argon-hash", "DE")).toThrow(DomainError);
    }
    expect(
      Player.create("player-1", "a".repeat(USERNAME_MAX_LENGTH), "argon-hash", "DE"),
    ).toBeDefined();
  });

  it("rejects an empty password hash", () => {
    expect(() => Player.create("player-1", "alice", "", "DE")).toThrow(DomainError);
  });

  it("serializes only the public player fields", () => {
    const player = Player.create("player-1", "alice", "private-argon-hash", "DE");

    expect(JSON.stringify(player)).toBe('{"id":"player-1","username":"alice"}');
    expect(JSON.stringify(player)).not.toContain("private-argon-hash");
  });
});
