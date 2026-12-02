import { DomainError } from "../shared/domain-error";
import type { Match } from "./match";
import type { Round } from "./round";

export type MatchStatus = "UPCOMING" | "STARTED" | "COMPLETED" | "EXPIRED";

/**
 * State (GoF): what a match allows and how it ends depends on its status. The match holds one of
 * the subclasses below and delegates to it. A transition returns the next state.
 *
 * Actions forbid by default, so a state overrides only what it allows and a forgotten override
 * throws. Queries are abstract, so every state must answer them and none can be silently wrong.
 */
export abstract class MatchState {
  abstract readonly status: MatchStatus;

  abstract isOver(): boolean;

  /** The winning player, or null while the match runs or when nobody won. */
  abstract winner(match: Match): string | null;

  start(): MatchState {
    throw new DomainError("CONFLICT", "Only an upcoming match can be started");
  }

  /** Return undefined while nobody can play. */
  currentRound(_rounds: readonly Round[]): Round | undefined {
    return undefined;
  }

  playableRound(_rounds: readonly Round[]): Round {
    throw new DomainError("CONFLICT", "The match is not running");
  }

  complete(): MatchState {
    throw new DomainError("CONFLICT", "Only a running match can be completed");
  }

  /** Ends the match because a player missed the turn deadline. */
  expire(): MatchState {
    throw new DomainError("CONFLICT", "Only a running match can expire");
  }
}

export class UpcomingState extends MatchState {
  readonly status = "UPCOMING";

  override isOver(): boolean {
    return false;
  }

  override winner(): string | null {
    return null;
  }

  override start(): MatchState {
    return new StartedState();
  }
}

export class StartedState extends MatchState {
  readonly status = "STARTED";

  override isOver(): boolean {
    return false;
  }

  override winner(): string | null {
    return null;
  }

  override currentRound(rounds: readonly Round[]): Round | undefined {
    return rounds.find((round) => round.status === "STARTED");
  }

  override playableRound(rounds: readonly Round[]): Round {
    return this.currentRound(rounds) as Round;
  }

  override complete(): MatchState {
    return new CompletedState();
  }

  override expire(): MatchState {
    return new ExpiredState();
  }
}

export class CompletedState extends MatchState {
  readonly status = "COMPLETED";

  override isOver(): boolean {
    return true;
  }

  /** The higher score wins; null on a draw. */
  override winner(match: Match): string | null {
    const [first, second] = match.players as [string, string];
    const firstScore = match.scoreOf(first);
    const secondScore = match.scoreOf(second);
    if (firstScore === secondScore) return null;
    return firstScore > secondScore ? first : second;
  }
}

export class ExpiredState extends MatchState {
  readonly status = "EXPIRED";

  override isOver(): boolean {
    return true;
  }

  override winner(match: Match): string | null {
    const hasAnyoneAnswered = match.rounds.some((round) => round.answers.length > 0);
    return hasAnyoneAnswered ? match.opponentOf(match.expiredBy as string) : null;
  }
}
