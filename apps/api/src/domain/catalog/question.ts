import { DomainError } from "../shared/domain-error";
import type { Difficulty } from "./difficulty";
import type { Language } from "./language";
import type { Answer } from "./question-type/answer";
import type { QuestionType } from "./question-type/question-type";

/** Answers arriving slightly after the time limit still count, to absorb network latency. */
export const ANSWER_GRACE_MS = 1_000;

export class Question {
  constructor(
    readonly id: string,
    readonly categoryId: string,
    readonly text: string,
    readonly difficulty: Difficulty,
    readonly type: QuestionType,
    readonly language: Language = "DE",
  ) {}

  get timeLimitMs(): number {
    return this.type.timeLimitMs;
  }

  remainingMs(shownAt: Date, now: Date): number {
    const elapsedMs = now.getTime() - shownAt.getTime();
    return Math.max(0, this.timeLimitMs - elapsedMs);
  }

  // The client does not send the kind: the question already knows it.
  readAnswer(input: unknown): Answer | null {
    if (input === null) return null;
    if (typeof input !== "object") throw new DomainError("INVALID", "answer must be an object");
    return this.type.readAnswer(input as Record<string, unknown>);
  }

  accuracy(answer: Answer | null, timeNeededMs: number): number {
    if (answer === null) return 0;
    if (answer.kind !== this.type.kind) {
      throw new DomainError("CONFLICT", `This question needs a ${this.type.kind} answer`);
    }
    const accuracy = this.type.accuracy(answer);
    return timeNeededMs <= this.timeLimitMs + ANSWER_GRACE_MS ? accuracy : 0;
  }
}
