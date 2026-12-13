import { describe, expect, it } from "bun:test";
import {
  AnswerOption,
  Category,
  Lobby,
  OpenLobbyFor,
  Question,
  QuestionFitsRound,
  SearchingLobbyOf,
} from "../../src/domain";

const now = new Date("2026-01-01T00:00:00.000Z");
const options = [
  new AnswerOption("right", "right", true),
  new AnswerOption("wrong-1", "wrong", false),
  new AnswerOption("wrong-2", "wrong", false),
  new AnswerOption("wrong-3", "wrong", false),
];

describe("repository selection specifications", () => {
  it("OpenLobbyFor matches only a searching lobby with the same mode, language, and another player", () => {
    const specification = new OpenLobbyFor("SOLO_RANDOM", "EN", "alice");
    const matchingLobby = Lobby.open("matching", "SOLO_RANDOM", "bob", now, "EN");
    const germanLobby = Lobby.open("german", "SOLO_RANDOM", "bob", now, "DE");
    const ownLobby = Lobby.open("own", "SOLO_RANDOM", "alice", now, "EN");

    expect(specification.isSatisfiedBy(matchingLobby)).toBe(true);
    expect(specification.isSatisfiedBy(germanLobby)).toBe(false);
    expect(specification.isSatisfiedBy(ownLobby)).toBe(false);
  });

  it("SearchingLobbyOf matches only a searching lobby containing the player", () => {
    const specification = new SearchingLobbyOf("alice");
    const ownLobby = Lobby.open("own", "SOLO_RANDOM", "alice", now, "DE");
    const otherLobby = Lobby.open("other", "SOLO_RANDOM", "bob", now, "DE");
    const completedLobby = Lobby.open("completed", "SOLO_RANDOM", "alice", now, "DE");
    completedLobby.join("bob");

    expect(specification.isSatisfiedBy(ownLobby)).toBe(true);
    expect(specification.isSatisfiedBy(otherLobby)).toBe(false);
    expect(specification.isSatisfiedBy(completedLobby)).toBe(false);
  });

  it("QuestionFitsRound filters by category, difficulty, language, and prior use", () => {
    const specification = new QuestionFitsRound("en-food", "EASY", "EN", ["used"]);
    const english = new Question("english", "en-food", "Prompt", "EASY", 1000, options, "EN");
    const german = new Question("german", "en-food", "Prompt", "EASY", 1000, options, "DE");
    const used = new Question("used", "en-food", "Prompt", "EASY", 1000, options, "EN");
    const wrongCategory = new Question("category", "food", "Prompt", "EASY", 1000, options, "EN");
    const wrongDifficulty = new Question(
      "difficulty",
      "en-food",
      "Prompt",
      "HARD",
      1000,
      options,
      "EN",
    );

    expect(specification.isSatisfiedBy(english)).toBe(true);
    expect(specification.isSatisfiedBy(german)).toBe(false);
    expect(specification.isSatisfiedBy(used)).toBe(false);
    expect(specification.isSatisfiedBy(wrongCategory)).toBe(false);
    expect(specification.isSatisfiedBy(wrongDifficulty)).toBe(false);
  });

  it("stores language on categories", () => {
    expect(new Category("food", "Food").language).toBe("DE");
    expect(new Category("en-food", "Food", "EN").language).toBe("EN");
  });
});
