import type { Answer } from "./answer";
import type { MultipleChoice } from "./multiple-choice";
import type { TextEntry } from "./text-entry";
import type { WordOrder } from "./word-order";

// Answers, views and names are derived from this list, so a new question type is added only here.
export type AnyQuestionType = MultipleChoice | TextEntry | WordOrder;
export type QuestionTypeKind = AnyQuestionType["kind"];
export type QuestionTypeView = ReturnType<AnyQuestionType["view"]>;

export interface QuestionType<
  TAnswer extends { readonly kind: string } = Answer,
  TView extends { readonly kind: TAnswer["kind"] } = QuestionTypeView,
> {
  readonly kind: TAnswer["kind"];
  readonly timeLimitMs: number;
  view(): TView;
  readAnswer(fields: Record<string, unknown>): TAnswer;
  solution(): TAnswer;
  accuracy(answer: TAnswer): number;
}
