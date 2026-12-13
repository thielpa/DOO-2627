import { describe, expect, it } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { OpenLobbyFor, QuestionFitsRound, SearchingLobbyOf } from "../../../src/domain";
import { MikroOrmCategoryRepository } from "../../../src/infrastructure/persistence/repositories/mikro-orm-category.repository";
import { MikroOrmLobbyRepository } from "../../../src/infrastructure/persistence/repositories/mikro-orm-lobby.repository";
import { MikroOrmQuestionRepository } from "../../../src/infrastructure/persistence/repositories/mikro-orm-question.repository";
import { Category } from "../../../src/domain";
import { Question } from "../../../src/domain";
import { Lobby } from "../../../src/domain";

describe("language-aware repository queries", () => {
  it("loads categories only for the selected language", async () => {
    let where: unknown;
    const em = {
      find: async (_entity: unknown, criteria: unknown) => {
        where = criteria;
        return [];
      },
    } as unknown as EntityManager;

    await new MikroOrmCategoryRepository(em).forLanguage("EN");

    expect(where).toEqual({ language: "EN" });
  });

  it("translates QuestionFitsRound into language, category, difficulty and exclusion criteria", async () => {
    let args: unknown[] = [];
    const em = {
      find: async (...callArgs: unknown[]) => {
        args = callArgs;
        return [];
      },
    } as unknown as EntityManager;

    await new MikroOrmQuestionRepository(em).pickRandom(
      new QuestionFitsRound("en-food", "EASY", "EN", ["q-used"]),
      3,
    );

    expect(args[0]).toBe(Question);
    expect(args[1]).toEqual({
      categoryId: "en-food",
      difficulty: "EASY",
      language: "EN",
      id: { $nin: ["q-used"] },
    });
    expect(args[2]).toMatchObject({ limit: 3 });
  });

  it("translates open-lobby and own-search specifications to language-aware filters", async () => {
    const calls: unknown[][] = [];
    const em = {
      findOne: async (...args: unknown[]) => {
        calls.push(args);
        return null;
      },
    } as unknown as EntityManager;
    const repository = new MikroOrmLobbyRepository(em);

    await repository.findOpenFor(new OpenLobbyFor("SOLO_RANDOM", "EN", "alice"));
    await repository.findSearchingBy(new SearchingLobbyOf("bob"));

    expect(calls[0]?.[0]).toBe(Lobby);
    expect(calls[0]?.[1]).toEqual({
      _mode: "SOLO_RANDOM",
      _language: "EN",
      _status: "SEARCHING",
      $not: { _players: { $contains: ["alice"] } },
    });
    expect(calls[1]?.[1]).toEqual({
      _status: "SEARCHING",
      _players: { $contains: ["bob"] },
    });
  });
});
