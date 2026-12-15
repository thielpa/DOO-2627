import { type EntityProperty, type Platform, Type } from "@mikro-orm/core";
import {
  AnswerOption,
  MultipleChoice,
  type QuestionType,
  type QuestionTypeKind,
  TextEntry,
  WordOrder,
} from "../../../domain";

export type QuestionTypeJson =
  | { kind: MultipleChoice["kind"]; options: { id: string; text: string; isCorrect: boolean }[] }
  | { kind: TextEntry["kind"]; accepted: string[] }
  | { kind: WordOrder["kind"]; words: string[] };

type OptionJson = { id: string; text: string; isCorrect: boolean };

// The constructors check the data, so a broken row fails when it is loaded, not later in a match.
const TYPE_BY_KIND: Record<QuestionTypeKind, (json: QuestionTypeJson) => QuestionType> = {
  MULTIPLE_CHOICE: (json) =>
    new MultipleChoice(
      listOf<OptionJson>(json, "options").map(
        ({ id, text, isCorrect }) => new AnswerOption(id, text, isCorrect),
      ),
    ),
  TEXT_ENTRY: (json) => new TextEntry(listOf<string>(json, "accepted")),
  WORD_ORDER: (json) => new WordOrder(listOf<string>(json, "words")),
};

function listOf<T>(json: QuestionTypeJson, key: string): T[] {
  const value = (json as Record<string, unknown>)[key];
  if (!Array.isArray(value)) throw new Error(`Question type "${json.kind}" needs "${key}"`);
  return value;
}

export function questionTypeToJson(type: QuestionType): QuestionTypeJson {
  if (type instanceof MultipleChoice) {
    return {
      kind: type.kind,
      options: type.options.map(({ id, text, isCorrect }) => ({ id, text, isCorrect })),
    };
  }
  if (type instanceof TextEntry) return { kind: type.kind, accepted: [...type.accepted] };
  if (type instanceof WordOrder) return { kind: type.kind, words: [...type.words] };
  throw new Error(`Cannot store question type ${type.kind}`);
}

export function questionTypeFromJson(json: QuestionTypeJson): QuestionType {
  if (typeof json !== "object" || json === null || !Object.hasOwn(TYPE_BY_KIND, json.kind)) {
    throw new Error(`Unknown question type ${JSON.stringify(json)}`);
  }
  return TYPE_BY_KIND[json.kind](json);
}

export class QuestionTypeType extends Type<QuestionType, string> {
  override convertToDatabaseValue(type: QuestionType): string {
    return JSON.stringify(questionTypeToJson(type));
  }

  // The driver parses jsonb already; a string only comes from other callers.
  override convertToJSValue(value: string | QuestionTypeJson): QuestionType {
    return questionTypeFromJson(typeof value === "string" ? JSON.parse(value) : value);
  }

  override compareAsType(): string {
    return "string";
  }

  override getColumnType(_prop: EntityProperty, _platform: Platform): string {
    return "jsonb";
  }
}
