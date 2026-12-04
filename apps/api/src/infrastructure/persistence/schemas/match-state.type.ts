import { type EntityProperty, type Platform, Type } from "@mikro-orm/core";
import {
  CompletedState,
  ExpiredState,
  type MatchState,
  type MatchStatus,
  StartedState,
  UpcomingState,
} from "../../../domain";

// Mappinf for getting the correct state object from the enum saved in the db
const STATE_BY_STATUS: Record<MatchStatus, new () => MatchState> = {
  UPCOMING: UpcomingState,
  STARTED: StartedState,
  COMPLETED: CompletedState,
  EXPIRED: ExpiredState,
};

export class MatchStateType extends Type<MatchState, string> {
  override convertToDatabaseValue(state: MatchState): string {
    return state.status;
  }

  override convertToJSValue(status: string): MatchState {
    const State = STATE_BY_STATUS[status as MatchStatus];
    if (!State) throw new Error(`Unknown match status "${status}"`);
    return new State();
  }

  override compareAsType(): string {
    return "string";
  }

  override getColumnType(prop: EntityProperty, platform: Platform): string {
    return platform.getVarcharTypeDeclarationSQL(prop);
  }
}
