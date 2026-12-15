import { describe, expect, it } from "bun:test";
import {
  ANSWER_GRACE_MS,
  AnswerOption,
  DomainError,
  MultipleChoice,
  Question,
} from "../../src/domain";

const question = new Question(
  "q1",
  "food",
  "das Brot",
  "EASY",
  new MultipleChoice([
    new AnswerOption("a", "bread", true),
    new AnswerOption("b", "butter", false),
    new AnswerOption("c", "cheese", false),
    new AnswerOption("d", "milk", false),
  ]),
  "DE",
);

describe("Question", () => {
  it("computes the remaining time from when it was shown, never below zero", () => {
    const shownAt = new Date("2026-01-01T00:00:00Z");
    const after = (ms: number) => new Date(shownAt.getTime() + ms);

    expect(question.remainingMs(shownAt, after(4_000))).toBe(6_000);
    expect(question.remainingMs(shownAt, after(30_000))).toBe(0);
  });

  it("lets the question type measure an answer within the time limit", () => {
    expect(question.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "a" }, 5_000)).toBe(1);
    expect(question.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "b" }, 5_000)).toBe(0);
  });

  it("still counts a correct answer within the grace period after the time limit", () => {
    expect(
      question.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "a" }, 10_000 + ANSWER_GRACE_MS),
    ).toBe(1);
  });

  it("counts a correct answer after the time limit and grace period as wrong", () => {
    expect(
      question.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "a" }, 10_001 + ANSWER_GRACE_MS),
    ).toBe(0);
  });

  it("gives nothing when the time ran out without an answer", () => {
    expect(question.accuracy(null, 10_000)).toBe(0);
  });

  it("reads an answer by its own kind, so the client does not send the kind", () => {
    expect(question.readAnswer({ optionId: "a" })).toEqual({
      kind: "MULTIPLE_CHOICE",
      optionId: "a",
    });
    expect(question.readAnswer(null)).toBeNull();
    expect(() => question.readAnswer({ text: "bread" })).toThrow(DomainError);
    expect(() => question.readAnswer("a")).toThrow(DomainError);
  });

  it("rejects an answer that does not fit, even when it is late", () => {
    expect(() => question.accuracy({ kind: "MULTIPLE_CHOICE", optionId: "x" }, 1)).toThrow(
      DomainError,
    );
  });

  it("rejects an answer of another kind before the question type sees it", () => {
    expect(() => question.accuracy({ kind: "TEXT_ENTRY", text: "bread" }, 1)).toThrow(DomainError);
  });
});
