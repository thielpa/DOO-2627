export type DomainErrorCode = "INVALID" | "NOT_FOUND" | "NOT_ALLOWED" | "CONFLICT";

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
