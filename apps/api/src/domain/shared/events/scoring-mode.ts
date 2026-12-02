/**
 * Part of the event contract, not of the Match context: the match only stores and publishes this
 * name and knows nothing about scoring. Gamification reads it from the event and picks the
 * strategy, so neither context imports the other.
 */
export type ScoringMode = "RANKED" | "FRIENDLY";
