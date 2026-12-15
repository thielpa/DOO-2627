import { describe, expect, it } from "bun:test";
import { DomainError, WordOrder } from "../../../src/domain";

const kind = new WordOrder(["Wann", "fährt", "der", "Zug", "ab"]);

describe("WordOrder", () => {
  it("measures the right order as 1 and any other order as 0", () => {
    expect(
      kind.accuracy({ kind: "WORD_ORDER", words: ["Wann", "fährt", "der", "Zug", "ab"] }),
    ).toBe(1);
    expect(
      kind.accuracy({ kind: "WORD_ORDER", words: ["Wann", "der", "Zug", "fährt", "ab"] }),
    ).toBe(0);
  });

  it("accepts equal words in either place", () => {
    const repeated = new WordOrder(["die", "Katze", "sieht", "die", "Maus"]);

    expect(
      repeated.accuracy({ kind: "WORD_ORDER", words: ["die", "Katze", "sieht", "die", "Maus"] }),
    ).toBe(1);
  });

  it("rejects an answer that does not use each given word exactly once", () => {
    expect(() =>
      kind.accuracy({ kind: "WORD_ORDER", words: ["Wann", "fährt", "der", "Zug"] }),
    ).toThrow(DomainError);
    expect(() =>
      kind.accuracy({ kind: "WORD_ORDER", words: ["Wann", "fährt", "der", "Bus", "ab"] }),
    ).toThrow(DomainError);
    expect(() =>
      kind.accuracy({ kind: "WORD_ORDER", words: ["Wann", "Wann", "der", "Zug", "ab"] }),
    ).toThrow(DomainError);
  });

  it("reads the ordered words from a request", () => {
    expect(kind.readAnswer({ words: ["ab", "Zug"] })).toEqual({
      kind: "WORD_ORDER",
      words: ["ab", "Zug"],
    });
    expect(() => kind.readAnswer({ words: [1, 2] })).toThrow(DomainError);
  });

  it("shows the words sorted, without the order, and reveals it after answering", () => {
    expect(kind.view()).toEqual({
      kind: "WORD_ORDER",
      words: ["ab", "der", "fährt", "Wann", "Zug"],
    });
    expect(kind.solution()).toEqual({
      kind: "WORD_ORDER",
      words: ["Wann", "fährt", "der", "Zug", "ab"],
    });
  });

  it("needs at least two non-blank words", () => {
    expect(() => new WordOrder(["Hallo"])).toThrow(DomainError);
    expect(() => new WordOrder(["Hallo", " "])).toThrow(DomainError);
  });
});
