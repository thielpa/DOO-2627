import { DomainError } from "../../shared/domain-error";
import type { QuestionType } from "./question-type";

export type OrderedWords = { readonly kind: WordOrder["kind"]; readonly words: readonly string[] };
export type WordOrderView = { kind: WordOrder["kind"]; words: string[] };

export class WordOrder implements QuestionType<OrderedWords, WordOrderView> {
  readonly kind = "WORD_ORDER";
  // Ordering words takes longer than choosing an option.
  readonly timeLimitMs = 20_000;

  constructor(readonly words: readonly string[]) {
    if (words.length < 2 || words.some((word) => word.trim() === "")) {
      throw new DomainError("CONFLICT", "Word order needs at least two non-blank words");
    }
  }

  readAnswer({ words }: Record<string, unknown>): OrderedWords {
    if (!Array.isArray(words) || !words.every((word) => typeof word === "string")) {
      throw new DomainError("INVALID", "words must be a list of strings");
    }
    return { kind: this.kind, words };
  }

  // Compared by text, so it does not matter which of two equal words was placed where.
  accuracy(answer: OrderedWords): number {
    if (!this.isUsingEachWordOnce(answer.words)) {
      throw new DomainError("CONFLICT", "The answer must use each given word exactly once");
    }
    return answer.words.every((word, i) => word === this.words[i]) ? 1 : 0;
  }

  // Sorted, so the order stays the same after a reload and does not give the solution away.
  view(): WordOrderView {
    return { kind: this.kind, words: this.sorted(this.words) };
  }

  solution(): OrderedWords {
    return { kind: this.kind, words: [...this.words] };
  }

  private isUsingEachWordOnce(words: readonly string[]): boolean {
    const expected = this.sorted(this.words);
    return (
      words.length === expected.length &&
      this.sorted(words).every((word, i) => word === expected[i])
    );
  }

  private sorted(words: readonly string[]): string[] {
    return [...words].sort((a, b) => a.localeCompare(b));
  }
}
