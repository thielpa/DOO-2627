import { DomainError } from "../../shared/domain-error";
import type { AnswerOption } from "../answer-option";
import type { QuestionType } from "./question-type";

export const OPTIONS_PER_QUESTION = 4;

export type ChosenOption = { readonly kind: MultipleChoice["kind"]; readonly optionId: string };
export type MultipleChoiceView = {
  kind: MultipleChoice["kind"];
  options: { id: string; text: string }[];
};

export class MultipleChoice implements QuestionType<ChosenOption, MultipleChoiceView> {
  readonly kind = "MULTIPLE_CHOICE";
  readonly timeLimitMs = 10_000;

  constructor(readonly options: readonly AnswerOption[]) {
    if (options.length !== OPTIONS_PER_QUESTION) {
      throw new DomainError("CONFLICT", `Multiple choice needs ${OPTIONS_PER_QUESTION} options`);
    }
    if (options.filter((option) => option.isCorrect).length !== 1) {
      throw new DomainError("CONFLICT", "Multiple choice needs exactly one correct option");
    }
  }

  readAnswer({ optionId }: Record<string, unknown>): ChosenOption {
    if (typeof optionId !== "string") throw new DomainError("INVALID", "optionId must be a string");
    return { kind: this.kind, optionId };
  }

  accuracy(answer: ChosenOption): number {
    if (!this.options.some((option) => option.id === answer.optionId)) {
      throw new DomainError(
        "CONFLICT",
        `Option ${answer.optionId} does not belong to this question`,
      );
    }
    return answer.optionId === this.correctOption().id ? 1 : 0;
  }

  view(): MultipleChoiceView {
    return { kind: this.kind, options: this.options.map(({ id, text }) => ({ id, text })) };
  }

  solution(): ChosenOption {
    return { kind: this.kind, optionId: this.correctOption().id };
  }

  private correctOption(): AnswerOption {
    // The constructor guarantees exactly one correct option.
    return this.options.find((option) => option.isCorrect) as AnswerOption;
  }
}
