import type { Difficulty } from "./difficulty";
import type { Language } from "./language";
import type { Question } from "./question";

/** A question matching the selected category, match language and difficulty, not previously used. */
export class QuestionFitsRound {
  constructor(
    readonly categoryId: string,
    readonly difficulty: Difficulty,
    readonly language: Language,
    readonly excludedQuestionIds: readonly string[],
  ) {}

  isSatisfiedBy(question: Question): boolean {
    return (
      question.categoryId === this.categoryId &&
      question.difficulty === this.difficulty &&
      question.language === this.language &&
      !this.excludedQuestionIds.includes(question.id)
    );
  }
}
