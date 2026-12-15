import { DomainError, type Language, type PlayerRepository } from "../domain";

export class GetPlayerLanguage {
  constructor(private readonly players: PlayerRepository) {}

  async execute(playerId: string): Promise<Language> {
    const player = await this.players.byId(playerId);
    if (!player) throw new DomainError("NOT_FOUND", "Player not found");
    return player.activeLanguage;
  }
}
