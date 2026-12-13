import { Question } from "../../../domain";
import { privateStateSchema } from "./private-state";
import { QuestionTypeType } from "./question-type.type";

export const QuestionSchema = privateStateSchema(Question, {
  tableName: "question",
  properties: {
    id: { type: "string", primary: true },
    categoryId: { type: "string", index: true },
    text: { type: "string" },
    difficulty: { type: "string" },
    type: { type: QuestionTypeType, fieldName: "type" },
  },
});
