import type { Player } from "./player";

export interface PlayerRepository {
  byId(id: string): Promise<Player | null>;
  byIds(ids: readonly string[]): Promise<Player[]>;
  byUsername(username: string): Promise<Player | null>;
  save(player: Player): Promise<void>;
}
