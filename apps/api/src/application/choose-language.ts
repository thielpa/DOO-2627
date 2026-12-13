import {
  DomainError,
  type Language,
  type LobbyRepository,
  Player,
  SearchingLobbyOf,
  type PlayerRepository,
} from "../domain";
import type { Transaction } from "./transaction";

export class ChooseLanguage {
  constructor(
    private readonly players: PlayerRepository,
    private readonly lobbies: LobbyRepository,
    private readonly transaction: Transaction,
  ) {}

  execute(playerId: string, language: Language): Promise<Language> {
    return this.transaction.run(async () => {
      // Serialize against matchmaking so a waiting lobby changes language atomically with its Player.
      await this.lobbies.lockMatchmaking("SOLO_RANDOM");
      const player = await this.players.byId(playerId);
      if (!player) throw new DomainError("NOT_FOUND", "Player not found");
      player.chooseLanguage(language);
      await this.players.save(player);

      const lobby = await this.lobbies.findSearchingBy(new SearchingLobbyOf(playerId));
      if (lobby && lobby.language !== language) {
        lobby.changeLanguage(language);
        await this.lobbies.save(lobby);
      }
      return player.activeLanguage;
    });
  }
}
