import { describe, expect, it } from "bun:test";
import { PostgreSqlPlatform } from "@mikro-orm/postgresql";
import {
  CompletedState,
  ExpiredState,
  type MatchState,
  StartedState,
  UpcomingState,
} from "../../../src/domain";
import { MatchStateType } from "../../../src/infrastructure/persistence/schemas/match-state.type";

const type = new MatchStateType();
const platform = new PostgreSqlPlatform();

describe("MatchStateType", () => {
  const states: MatchState[] = [
    new UpcomingState(),
    new StartedState(),
    new CompletedState(),
    new ExpiredState(),
  ];

  it.each(states)("stores $status as its name and restores the same kind of state", (state) => {
    const stored = type.convertToDatabaseValue(state);
    const restored = type.convertToJSValue(stored);

    expect(stored).toBe(state.status);
    expect(restored).toBeInstanceOf(state.constructor as new () => MatchState);
  });

  it("rejects an unknown status instead of loading a match without state", () => {
    expect(() => type.convertToJSValue("PAUSED")).toThrow('Unknown match status "PAUSED"');
  });

  it("keeps the column a varchar", () => {
    expect(type.getColumnType({ length: 255 } as never, platform)).toBe("varchar(255)");
  });
});
