import { describe, expect, it } from "bun:test";
import {
  AnswerOption,
  MultipleChoice,
  type QuestionType,
  TextEntry,
  WordOrder,
} from "../../../src/domain";
import { QuestionTypeType } from "../../../src/infrastructure/persistence/schemas/question-type.type";

const type = new QuestionTypeType();

const multipleChoice = new MultipleChoice([
  new AnswerOption("a", "bread", true),
  new AnswerOption("b", "butter", false),
  new AnswerOption("c", "cheese", false),
  new AnswerOption("d", "milk", false),
]);

describe("QuestionTypeType", () => {
  it("stores the kind with its data", () => {
    expect(JSON.parse(type.convertToDatabaseValue(new TextEntry(["die Rechnung"])))).toEqual({
      kind: "TEXT_ENTRY",
      accepted: ["die Rechnung"],
    });
    expect(JSON.parse(type.convertToDatabaseValue(multipleChoice)).options[0]).toEqual({
      id: "a",
      text: "bread",
      isCorrect: true,
    });
  });

  const kinds: [string, QuestionType][] = [
    ["MultipleChoice", multipleChoice],
    ["TextEntry", new TextEntry(["die Fahrkarte", "das Ticket"])],
    ["WordOrder", new WordOrder(["Wann", "fährt", "der", "Zug", "ab"])],
  ];

  it.each(kinds)("restores %s from the parsed jsonb", (_, kind) => {
    const restored = type.convertToJSValue(JSON.parse(type.convertToDatabaseValue(kind)));

    expect(restored).toBeInstanceOf(kind.constructor as new (...args: never[]) => QuestionType);
    expect(restored.view()).toEqual(kind.view());
    expect(restored.solution()).toEqual(kind.solution());
  });

  it("refuses unknown or broken data", () => {
    expect(() => type.convertToJSValue({ kind: "AUDIO" } as never)).toThrow();
    expect(() => type.convertToJSValue({ kind: "TEXT_ENTRY" } as never)).toThrow();
    expect(() => type.convertToJSValue({ kind: "WORD_ORDER", words: ["eins"] })).toThrow();
  });
});
