import { DomainError, type GameMode, type LobbyRepository } from "../domain";

const GAME_MODE: GameMode = "SOLO_RANDOM";

/** Takes a player out of matchmaking while their lobby still waits for an opponent. */
export class CancelSearch {
  constructor(private readonly lobbies: LobbyRepository) {}

  async execute(lobbyId: string, playerId: string): Promise<void> {
    // Same lock as SearchRandomOpponent, so an opponent cannot join while the lobby is cancelled.
    await this.lobbies.lockMatchmaking(GAME_MODE);
    const lobby = await this.lobbies.byId(lobbyId);
    if (!lobby) throw new DomainError("NOT_FOUND", "Lobby not found");
    lobby.cancel(playerId);
    await this.lobbies.save(lobby);
  }
}
