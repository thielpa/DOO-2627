import type { AnyQuestionType } from "./question-type";

// Derived from the kinds, so the answers are not listed a second time. Each answer is tagged with
// its kind, so the client can tell the given answer and the solution apart.
export type Answer = ReturnType<AnyQuestionType["solution"]>;
