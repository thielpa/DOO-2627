import { DomainError } from "../../shared/domain-error";
import { UtcDay } from "../../shared/utc-day";
import type { FinishedMatch } from "../finished-match";
import type { Reward } from "../reward";
import type { RewardCounts } from "../reward-counts";

export type DailyQuestKind = "PLAY_MATCHES" | "WIN_MATCHES" | "CORRECT_ANSWERS";

export interface DailyQuestDefinition {
  questType: DailyQuestKind;
  name: string;
  target: number;
  rewardPoints: number;
  counter: keyof RewardCounts;
}

/** The canonical display, target, reward, and progress-counter definitions for daily quests. */
export const DAILY_QUEST_DEFINITIONS = [
  {
    questType: "PLAY_MATCHES",
    name: "Play 3 matches",
    target: 3,
    rewardPoints: 50,
    counter: "matchesPlayed",
  },
  {
    questType: "WIN_MATCHES",
    name: "Win 1 match",
    target: 1,
    rewardPoints: 30,
    counter: "matchesWon",
  },
  {
    questType: "CORRECT_ANSWERS",
    name: "Answer 10 questions correctly",
    target: 10,
    rewardPoints: 40,
    counter: "correctAnswers",
  },
] as const satisfies readonly DailyQuestDefinition[];

function definitionFor(questType: DailyQuestKind): DailyQuestDefinition {
  const definition = DAILY_QUEST_DEFINITIONS.find((item) => item.questType === questType);
  if (!definition) throw new DomainError("CONFLICT", "Unknown daily quest type");
  return definition;
}

/** A reward whose progress applies only to matches finished on one UTC calendar date. */
export class DailyQuest implements Reward {
  readonly type = "DAILY_QUEST" as const;
  readonly name: string;
  readonly target: number;
  readonly rewardPoints: number;
  readonly validOn: string;
  private readonly utcDay: UtcDay;
  private readonly counter: keyof RewardCounts;

  private constructor(
    readonly id: string,
    readonly questType: DailyQuestKind,
    validOn: string,
  ) {
    if (!id) throw new DomainError("CONFLICT", "Daily quest ID cannot be empty");
    const definition = definitionFor(questType);
    this.name = definition.name;
    this.target = definition.target;
    this.rewardPoints = definition.rewardPoints;
    this.counter = definition.counter;
    try {
      this.utcDay = UtcDay.fromString(validOn);
    } catch (error) {
      if (error instanceof DomainError) {
        throw new DomainError("CONFLICT", "Daily quest date must be a valid UTC date");
      }
      throw error;
    }
    this.validOn = this.utcDay.toString();
  }

  static create(id: string, questType: DailyQuestKind, validOn: string): DailyQuest {
    return new DailyQuest(id, questType, validOn);
  }

  /** Template Method: first scope the match to this UTC day, then measure its reward counts. */
  appliesTo(match: FinishedMatch): boolean {
    if (!Number.isFinite(match.finishedAt.getTime())) {
      throw new DomainError("CONFLICT", "Finished match time must be a valid date");
    }
    return this.utcDay.contains(match.finishedAt);
  }

  isCompletedBy(counts: RewardCounts): boolean {
    return this.measure(counts) >= this.target;
  }

  progressOf(counts: RewardCounts): number {
    return Math.min(this.measure(counts), this.target);
  }

  private measure(counts: RewardCounts): number {
    return counts[this.counter];
  }
}
