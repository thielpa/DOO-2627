import type { Language } from "../catalog/language";
import type { GameMode } from "./game-mode";
import type { Lobby } from "./lobby";

/** A searching lobby of the same mode and language that does not contain this player. */
export class OpenLobbyFor {
  constructor(
    readonly mode: GameMode,
    readonly language: Language,
    readonly excludingPlayerId: string,
  ) {}

  isSatisfiedBy(lobby: Lobby): boolean {
    return (
      lobby.status === "SEARCHING" &&
      lobby.mode === this.mode &&
      lobby.language === this.language &&
      !lobby.isParticipant(this.excludingPlayerId)
    );
  }
}
