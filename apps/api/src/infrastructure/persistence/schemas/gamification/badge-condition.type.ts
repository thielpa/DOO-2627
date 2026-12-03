import { type EntityProperty, type Platform, Type } from "@mikro-orm/core";
import {
  AllOf,
  AnyOf,
  type Condition,
  type ConditionKind,
  CorrectAnswers,
  PlayMatches,
  WinMatches,
} from "../../../../domain";

/** The stored shape of a condition, e.g. `{"kind":"AllOf","children":[{"kind":"WinMatches","n":5}]}`. */
export type ConditionJson =
  | { kind: "WinMatches" | "CorrectAnswers" | "PlayMatches"; n: number }
  | { kind: "AllOf" | "AnyOf"; children: ConditionJson[] };

// Which class each stored kind becomes; the children of a composite are built the same way.
const CONDITION_BY_KIND: Record<ConditionKind, (json: ConditionJson) => Condition> = {
  WinMatches: (json) => new WinMatches(countOf(json)),
  CorrectAnswers: (json) => new CorrectAnswers(countOf(json)),
  PlayMatches: (json) => new PlayMatches(countOf(json)),
  AllOf: (json) => new AllOf(...childrenOf(json).map(conditionFromJson)),
  AnyOf: (json) => new AnyOf(...childrenOf(json).map(conditionFromJson)),
};

function countOf(json: ConditionJson): number {
  if (!("n" in json) || !Number.isInteger(json.n)) {
    throw new Error(`Condition "${json.kind}" needs a whole number "n"`);
  }
  return json.n;
}

function childrenOf(json: ConditionJson): ConditionJson[] {
  if (!("children" in json) || !Array.isArray(json.children)) {
    throw new Error(`Condition "${json.kind}" needs "children"`);
  }
  return json.children;
}

export function conditionToJson(condition: Condition): ConditionJson {
  if (condition instanceof AllOf || condition instanceof AnyOf) {
    return { kind: condition.kind, children: condition.children.map(conditionToJson) };
  }
  const { kind, n } = condition as WinMatches | CorrectAnswers | PlayMatches;
  return { kind, n };
}

export function conditionFromJson(json: ConditionJson): Condition {
  if (typeof json !== "object" || json === null || !Object.hasOwn(CONDITION_BY_KIND, json.kind)) {
    throw new Error(`Unknown condition ${JSON.stringify(json)}`);
  }
  return CONDITION_BY_KIND[json.kind](json);
}

/** Stores a badge's condition tree as one jsonb column. */
export class BadgeConditionType extends Type<Condition, string> {
  override convertToDatabaseValue(condition: Condition): string {
    return JSON.stringify(conditionToJson(condition));
  }

  // The driver parses jsonb already; a string only comes from other callers.
  override convertToJSValue(value: string | ConditionJson): Condition {
    return conditionFromJson(typeof value === "string" ? JSON.parse(value) : value);
  }

  override compareAsType(): string {
    return "string";
  }

  override getColumnType(_prop: EntityProperty, _platform: Platform): string {
    return "jsonb";
  }
}
