import type {
  BadgeRepository,
  MatchCompleted,
  MatchExpired,
  MatchRepository,
  RewardProgressRepository,
  RewardSource,
  ScoreRepository,
} from "../../domain";
import type { EventDispatcher } from "../event-dispatcher";
import { ListMyBadges } from "./badge/list-my-badges";
import { GetLeaderboard } from "./get-leaderboard";
import { GetMatchPoints } from "./get-match-points";
import type { LeaderboardQuery } from "./leaderboard-query";
import { ScoreFinishedMatch } from "./score-finished-match";

export type { EarnedBadge, LockedBadge, MyBadges } from "./badge/list-my-badges";
export type { MatchPoints } from "./get-match-points";
export type { Leaderboard, LeaderboardEntry, LeaderboardQuery } from "./leaderboard-query";

/**
 * Handlers for the events of the Match context, by event type, to subscribe on the event
 * dispatcher (see main.ts). They run in the transaction of the move that finished the match, on
 * purpose: if they fail, that move (the last answer, or the expiry) fails and is rolled back.
 */
export interface GamificationEventHandlers {
  MatchCompleted: (event: MatchCompleted) => Promise<void>;
  MatchExpired: (event: MatchExpired) => Promise<void>;
}

export interface GamificationRepositories {
  matches: MatchRepository;
  scores: ScoreRepository;
  badges: BadgeRepository;
  leaderboard: LeaderboardQuery;
  rewardProgresses: RewardProgressRepository;
  rewardSources: readonly RewardSource[];
}

export function createGamificationUseCases(
  {
    matches,
    scores,
    badges,
    leaderboard,
    rewardProgresses,
    rewardSources,
  }: GamificationRepositories,
  events: EventDispatcher,
  now: () => Date,
) {
  const scoreFinishedMatch = new ScoreFinishedMatch(
    scores,
    rewardProgresses,
    rewardSources,
    events,
    now,
  );
  const gamificationEventHandlers: GamificationEventHandlers = {
    MatchCompleted: (event) => scoreFinishedMatch.handle(event),
    MatchExpired: (event) => scoreFinishedMatch.handle(event),
  };
  return {
    gamificationEventHandlers,
    getMatchPoints: new GetMatchPoints(matches, scores),
    getLeaderboard: new GetLeaderboard(leaderboard),
    listMyBadges: new ListMyBadges(badges, rewardProgresses),
  };
}
