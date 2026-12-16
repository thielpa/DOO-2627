import { isLanguage, type Language } from "../catalog/language";
import { DomainError } from "../shared/domain-error";

/** A new Player plays in German until they choose another language. */
export const NEW_PLAYER_LANGUAGE: Language = "DE";

export const USERNAME_MAX_LENGTH = 30;

function isValidUsername(username: string): boolean {
  return (
    username.length > 0 && username.length <= USERNAME_MAX_LENGTH && username.trim() === username
  );
}

/** Public representation of a Player. Authentication data is deliberately excluded. */
export interface PlayerJson {
  id: string;
  username: string;
}

/** Aggregate root for a player's account identity and credential hash. */
export class Player {
  // Constructor is used by the factory and by persistence to rebuild a player.
  constructor(
    private readonly _id: string,
    private readonly _username: string,
    private readonly _passwordHash: string,
    private _activeLanguage: Language,
  ) {}

  static create(
    id: string,
    username: string,
    passwordHash: string,
    activeLanguage: Language,
  ): Player {
    if (id.length === 0) {
      throw new DomainError("CONFLICT", "Player ID cannot be empty");
    }
    if (!isValidUsername(username)) {
      throw new DomainError(
        "INVALID",
        `A username needs 1 to ${USERNAME_MAX_LENGTH} characters and no spaces at its ends`,
      );
    }
    if (passwordHash.length === 0) {
      throw new DomainError("CONFLICT", "Player password hash cannot be empty");
    }
    if (!isLanguage(activeLanguage)) {
      throw new DomainError("CONFLICT", "Player language is not supported");
    }

    return new Player(id, username, passwordHash, activeLanguage);
  }

  get id(): string {
    return this._id;
  }

  get username(): string {
    return this._username;
  }

  /** Used by authentication application code; never included in the public JSON view. */
  get passwordHash(): string {
    return this._passwordHash;
  }

  get activeLanguage(): Language {
    return this._activeLanguage;
  }

  chooseLanguage(language: Language): void {
    if (!isLanguage(language))
      throw new DomainError("CONFLICT", "Player language is not supported");
    this._activeLanguage = language;
  }

  toJSON(): PlayerJson {
    return { id: this._id, username: this._username };
  }
}
