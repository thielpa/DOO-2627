import {
  DomainError,
  type GameMode,
  Lobby,
  type LobbyRepository,
  type MatchRepository,
  OpenLobbyFor,
  type PlayerRepository,
  SearchingLobbyOf,
} from "../domain";
import { createStartedMatch } from "./start-match";
import type { Transaction } from "./transaction";

export type SearchResult =
  | { status: "searching"; lobbyId: string }
  | { status: "matched"; matchId: string };

const GAME_MODE: GameMode = "SOLO_RANDOM";

export class SearchRandomOpponent {
  constructor(
    private readonly lobbies: LobbyRepository,
    private readonly matches: MatchRepository,
    private readonly players: PlayerRepository,
    private readonly transaction: Transaction,
    private readonly now: () => Date,
    private readonly turnTimeoutMs: number,
  ) {}

  execute(playerId: string): Promise<SearchResult> {
    return this.transaction.run(async () => {
      // Lock first: otherwise two concurrent searches (even by the same player) could both
      // miss each other's lobby and both open a new one.
      await this.lobbies.lockMatchmaking(GAME_MODE);
      const player = await this.players.byId(playerId);
      if (!player) throw new DomainError("NOT_FOUND", "Player not found");

      const ownLobby = await this.lobbies.findSearchingBy(new SearchingLobbyOf(playerId));
      if (ownLobby) return { status: "searching", lobbyId: ownLobby.id };

      const openLobby = await this.lobbies.findOpenFor(
        new OpenLobbyFor(GAME_MODE, player.activeLanguage, playerId),
      );
      if (!openLobby) {
        const lobby = Lobby.open(crypto.randomUUID(), GAME_MODE, playerId, this.now(), player.activeLanguage);
        await this.lobbies.save(lobby);
        return { status: "searching", lobbyId: lobby.id };
      }

      openLobby.join(playerId);
      const [first, second] = openLobby.players as [string, string];
      const match = await createStartedMatch(
        this.matches,
        [first, second],
        GAME_MODE,
        "RANKED",
        this.now(),
        this.turnTimeoutMs,
        openLobby.language,
      );
      openLobby.start(match.id);
      await this.lobbies.save(openLobby);
      return { status: "matched", matchId: match.id };
    });
  }
}
