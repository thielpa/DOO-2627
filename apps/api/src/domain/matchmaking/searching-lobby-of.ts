import type { Lobby } from "./lobby";

/** A searching lobby that already contains this player. */
export class SearchingLobbyOf {
  constructor(readonly playerId: string) {}

  isSatisfiedBy(lobby: Lobby): boolean {
    return lobby.status === "SEARCHING" && lobby.isParticipant(this.playerId);
  }
}
