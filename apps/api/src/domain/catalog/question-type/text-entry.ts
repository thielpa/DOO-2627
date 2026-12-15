import { DomainError } from "../../shared/domain-error";
import type { QuestionType } from "./question-type";

// In short words such as articles, one letter changes the meaning ("den" is not "der").
export const MIN_LETTERS_FOR_TYPO = 4;
export const MAX_TEXT_LENGTH = 200;

export type TypedText = { readonly kind: TextEntry["kind"]; readonly text: string };
export type TextEntryView = { kind: TextEntry["kind"] };

export class TextEntry implements QuestionType<TypedText, TextEntryView> {
  readonly kind = "TEXT_ENTRY";
  // Typing takes longer than choosing an option.
  readonly timeLimitMs = 20_000;

  constructor(readonly accepted: readonly string[]) {
    if (accepted.length === 0 || accepted.some((text) => this.normalizedWords(text).length === 0)) {
      throw new DomainError("CONFLICT", "Text entry needs at least one non-blank spelling");
    }
  }

  readAnswer({ text }: Record<string, unknown>): TypedText {
    if (typeof text !== "string") throw new DomainError("INVALID", "text must be a string");
    if (text.length > MAX_TEXT_LENGTH) throw new DomainError("INVALID", "text is too long");
    return { kind: this.kind, text };
  }

  accuracy(answer: TypedText): number {
    const given = this.normalizedWords(answer.text);
    const spellings = this.accepted.flatMap((text) => [text, this.withUmlautsWrittenOut(text)]);
    const best = Math.max(
      ...spellings.map((text) => this.accuracyOf(given, this.normalizedWords(text))),
    );
    return Math.round(best * 100) / 100;
  }

  view(): TextEntryView {
    return { kind: this.kind };
  }

  solution(): TypedText {
    return { kind: this.kind, text: this.accepted[0] as string };
  }

  private accuracyOf(given: string[], expected: string[]): number {
    if (given.length !== expected.length) return 0;
    let typos = 0;
    for (const [i, word] of expected.entries()) {
      const distance = this.levenshtein(given[i] as string, word);
      const allowed = word.length >= MIN_LETTERS_FOR_TYPO ? 1 : 0;
      if (distance > allowed) return 0;
      typos += distance;
    }
    return 1 - typos / expected.join("").length;
  }

  // Umlauts and accents are hard to type on many keyboards, and case and punctuation do not
  // change the meaning, so none of them may make an answer wrong.
  private normalizedWords(text: string): string[] {
    return text
      .normalize("NFC")
      .toLowerCase()
      .replaceAll("ß", "ss")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .split(/\s+/)
      .filter((word) => word.length > 0);
  }

  // Without umlauts on the keyboard, Germans write them out ("schoen" for "schön"). Only the
  // solution is written out, so other words with "oe" in them are not changed.
  private withUmlautsWrittenOut(text: string): string {
    return text.normalize("NFC").replace(/[äöüÄÖÜ]/g, (umlaut) => `${umlaut.normalize("NFD")[0]}e`);
  }

  private levenshtein(a: string, b: string): number {
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const current = [i];
      for (let j = 1; j <= b.length; j++) {
        const substitution = (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1);
        current[j] = Math.min(
          (previous[j] as number) + 1,
          (current[j - 1] as number) + 1,
          substitution,
        );
      }
      previous = current;
    }
    return previous[b.length] as number;
  }
}
