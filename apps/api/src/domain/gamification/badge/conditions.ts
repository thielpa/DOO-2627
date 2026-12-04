import { DomainError } from "../../shared/domain-error";
import type { RewardCounts } from "../reward-counts";
import type { Specification } from "./specification";

export type ConditionKind = "WinMatches" | "CorrectAnswers" | "PlayMatches" | "AllOf" | "AnyOf";

/** A badge's rule over what a player has achieved since the badge exists. */
export interface Condition extends Specification<RewardCounts> {
  readonly kind: ConditionKind;
  /** Reads like a goal for the player, e.g. "Win 5 matches". */
  describe(): string;
}

/** A single condition: at least `n` of one count. */
abstract class CountCondition implements Condition {
  abstract readonly kind: ConditionKind;

  protected constructor(readonly n: number) {
    if (!Number.isInteger(n) || n < 1) {
      throw new DomainError("CONFLICT", "A condition needs a whole number of at least 1");
    }
  }

  protected abstract countOf(counts: RewardCounts): number;
  abstract describe(): string;

  isSatisfiedBy(counts: RewardCounts): boolean {
    return this.countOf(counts) >= this.n;
  }

  progress(counts: RewardCounts): number {
    return Math.min(1, this.countOf(counts) / this.n);
  }
}

export class WinMatches extends CountCondition {
  readonly kind = "WinMatches";

  constructor(n: number) {
    super(n);
  }

  protected countOf(counts: RewardCounts): number {
    return counts.matchesWon;
  }

  describe(): string {
    return `Win ${this.n} ${this.n === 1 ? "match" : "matches"}`;
  }
}

export class CorrectAnswers extends CountCondition {
  readonly kind = "CorrectAnswers";

  constructor(n: number) {
    super(n);
  }

  protected countOf(counts: RewardCounts): number {
    return counts.correctAnswers;
  }

  describe(): string {
    return `Answer ${this.n} ${this.n === 1 ? "question" : "questions"} correctly`;
  }
}

export class PlayMatches extends CountCondition {
  readonly kind = "PlayMatches";

  constructor(n: number) {
    super(n);
  }

  protected countOf(counts: RewardCounts): number {
    return counts.matchesPlayed;
  }

  describe(): string {
    return `Play ${this.n} ${this.n === 1 ? "match" : "matches"}`;
  }
}

/**
 * Composite (GoF): a condition made of child conditions, checked like a single one. Children may
 * be composites themselves.
 */
abstract class CompositeCondition implements Condition {
  abstract readonly kind: ConditionKind;
  protected abstract readonly joiner: string;

  protected constructor(readonly children: readonly Condition[]) {
    if (children.length === 0) {
      throw new DomainError("CONFLICT", "A condition made of others needs at least one child");
    }
  }

  abstract isSatisfiedBy(counts: RewardCounts): boolean;
  abstract progress(counts: RewardCounts): number;

  describe(): string {
    const parts = this.children.map((child) => child.describe());
    return parts.length === 1 ? (parts[0] ?? "") : parts.join(this.joiner);
  }
}

/** Satisfied when every child is; as far along as its furthest-behind child. */
export class AllOf extends CompositeCondition {
  readonly kind = "AllOf";
  protected readonly joiner = " and ";

  constructor(...children: Condition[]) {
    super(children);
  }

  isSatisfiedBy(counts: RewardCounts): boolean {
    return this.children.every((child) => child.isSatisfiedBy(counts));
  }

  progress(counts: RewardCounts): number {
    return Math.min(...this.children.map((child) => child.progress(counts)));
  }
}

/** Satisfied when some child is; as far along as its furthest-ahead child. */
export class AnyOf extends CompositeCondition {
  readonly kind = "AnyOf";
  protected readonly joiner = " or ";

  constructor(...children: Condition[]) {
    super(children);
  }

  isSatisfiedBy(counts: RewardCounts): boolean {
    return this.children.some((child) => child.isSatisfiedBy(counts));
  }

  progress(counts: RewardCounts): number {
    return Math.max(...this.children.map((child) => child.progress(counts)));
  }
}
