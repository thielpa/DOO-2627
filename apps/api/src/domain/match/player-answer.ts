import type { Answer } from "../catalog/question-type/answer";

export type Verdict = "CORRECT" | "ALMOST" | "WRONG";

export class PlayerAnswer {
  constructor(
    readonly playerId: string,
    readonly questionId: string,
    readonly given: Answer | null,
    readonly timeNeededMs: number,
    // Stored so partial points can be added later.
    readonly accuracy: number,
  ) {}

  get verdict(): Verdict {
    if (this.accuracy >= 1) return "CORRECT";
    return this.accuracy > 0 ? "ALMOST" : "WRONG";
  }

  // Until there are partial points, an almost correct answer earns the full point.
  get isCorrect(): boolean {
    return this.verdict !== "WRONG";
  }
}
