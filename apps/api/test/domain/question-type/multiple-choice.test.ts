import { describe, expect, it } from "bun:test";
import { AnswerOption, DomainError, MultipleChoice } from "../../../src/domain";

const options = () => [
  new AnswerOption("a", "bread", true),
  new AnswerOption("b", "butter", false),
  new AnswerOption("c", "cheese", false),
  new AnswerOption("d", "milk", false),
];
const kind = new MultipleChoice(options());

describe("MultipleChoice", () => {
  it("measures the correct option as 1 and a wrong one as 0", () => {
    expect(kind.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "a" })).toBe(1);
    expect(kind.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "b" })).toBe(0);
  });

  it("rejects an option of another question", () => {
    expect(() => kind.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "x" })).toThrow(DomainError);
  });

  it("reads the chosen option from a request", () => {
    expect(kind.readAnswer({ optionId: "b" })).toEqual({ kind: "MULTIPLE_CHOICE", optionId: "b" });
    expect(() => kind.readAnswer({ optionId: 1 })).toThrow(DomainError);
  });

  it("shows the options without revealing which one is correct", () => {
    expect(kind.view()).toEqual({
      kind: "MULTIPLE_CHOICE",
      options: [
        { id: "a", text: "bread" },
        { id: "b", text: "butter" },
        { id: "c", text: "cheese" },
        { id: "d", text: "milk" },
      ],
    });
    expect(kind.solution()).toEqual({ kind: "MULTIPLE_CHOICE", optionId: "a" });
  });

  it("needs exactly one correct option", () => {
    const twoCorrect = options().map((o) => new AnswerOption(o.id, o.text, o.id !== "c"));
    expect(() => new MultipleChoice(twoCorrect)).toThrow(DomainError);
  });

  it("needs exactly four options", () => {
    expect(() => new MultipleChoice(options().slice(0, 2))).toThrow(DomainError);
  });
});
