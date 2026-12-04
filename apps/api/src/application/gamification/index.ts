import type {
  MatchCompleted,
  MatchExpired,
  MatchRepository,
  RewardProgressRepository,
  RewardSource,
  ScoreRepository,
} from "../../domain";
import type { EventDispatcher } from "../event-dispatcher";
import { GetMatchPoints } from "./get-match-points";
import { ScoreFinishedMatch } from "./score-finished-match";

export type { MatchPoints } from "./get-match-points";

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
  rewardProgresses: RewardProgressRepository;
  rewardSources: readonly RewardSource[];
}

export function createGamificationUseCases(
  { matches, scores, rewardProgresses, rewardSources }: GamificationRepositories,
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
  };
}
