import { describe, expect, it } from "bun:test";
import { PostgreSqlPlatform } from "@mikro-orm/postgresql";
import {
  AllOf,
  AnyOf,
  type Condition,
  CorrectAnswers,
  PlayMatches,
  WinMatches,
} from "../../../src/domain";
import { BadgeConditionType } from "../../../src/infrastructure/persistence/schemas/gamification/badge-condition.type";

const type = new BadgeConditionType();
const platform = new PostgreSqlPlatform();

describe("BadgeConditionType", () => {
  it("stores a single condition as its kind and number", () => {
    expect(JSON.parse(type.convertToDatabaseValue(new WinMatches(1)))).toEqual({
      kind: "WinMatches",
      n: 1,
    });
  });

  it("stores a composite with its children", () => {
    const stored = type.convertToDatabaseValue(
      new AllOf(new WinMatches(5), new CorrectAnswers(50)),
    );

    expect(JSON.parse(stored)).toEqual({
      kind: "AllOf",
      children: [
        { kind: "WinMatches", n: 5 },
        { kind: "CorrectAnswers", n: 50 },
      ],
    });
  });

  const conditions: [string, Condition][] = [
    ["WinMatches", new WinMatches(3)],
    ["CorrectAnswers", new CorrectAnswers(20)],
    ["PlayMatches", new PlayMatches(7)],
    ["AllOf", new AllOf(new WinMatches(5), new CorrectAnswers(50))],
    ["AnyOf", new AnyOf(new PlayMatches(10), new CorrectAnswers(30))],
    ["nested", new AnyOf(new WinMatches(9), new AllOf(new PlayMatches(2), new CorrectAnswers(4)))],
  ];

  it.each(conditions)("restores %s as the same condition", (_name, condition) => {
    const restored = type.convertToJSValue(type.convertToDatabaseValue(condition));

    expect(restored).toEqual(condition);
    expect(restored).toBeInstanceOf(condition.constructor as new (...args: never[]) => Condition);
  });

  it("restores a condition from the parsed JSON the driver returns", () => {
    const restored = type.convertToJSValue({
      kind: "AnyOf",
      children: [{ kind: "PlayMatches", n: 10 }],
    });

    expect(restored).toEqual(new AnyOf(new PlayMatches(10)));
  });

  it("rejects an unknown kind instead of loading a badge without a rule", () => {
    expect(() => type.convertToJSValue('{"kind":"Flawless","n":1}')).toThrow("Unknown condition");
  });

  it("rejects stored values that are not a valid condition", () => {
    expect(() => type.convertToJSValue('{"kind":"toString","n":1}')).toThrow("Unknown condition");
    expect(() => type.convertToJSValue("null")).toThrow("Unknown condition");
    expect(() => type.convertToJSValue('{"kind":"WinMatches","n":"5"}')).toThrow("whole number");
    expect(() => type.convertToJSValue('{"kind":"AllOf"}')).toThrow('needs "children"');
  });

  it("uses a jsonb column", () => {
    expect(type.getColumnType({} as never, platform)).toBe("jsonb");
  });
});
