import type { NewEvent, RewardClaimed, RewardCompleted } from "../shared/events";
import { DomainError } from "../shared/domain-error";
import type { FinishedMatch } from "./finished-match";
import type { DailyQuest } from "./quest/daily-quest";
import type { Reward } from "./reward";
import { addCounts, type RewardCounts } from "./reward-counts";

export type RewardStatus = "IN_PROGRESS" | "COMPLETED" | "CLAIMED";

export class RewardProgress {
  private _events?: (RewardCompleted | RewardClaimed)[];

  private constructor(
    private readonly _id: string,
    private readonly _playerId: string,
    private readonly _rewardId: string,
    private _matchesPlayed: number,
    private _matchesWon: number,
    private _correctAnswers: number,
    private _status: RewardStatus,
    private _completedAt: Date | null,
    private _claimedAt: Date | null,
  ) {}

  static start(id: string, playerId: string, rewardId: string): RewardProgress {
    return new RewardProgress(id, playerId, rewardId, 0, 0, 0, "IN_PROGRESS", null, null);
  }

  get id(): string {
    return this._id;
  }

  get playerId(): string {
    return this._playerId;
  }

  get rewardId(): string {
    return this._rewardId;
  }

  /** What the player has achieved towards the reward so far. */
  get counts(): RewardCounts {
    return {
      matchesPlayed: this._matchesPlayed,
      matchesWon: this._matchesWon,
      correctAnswers: this._correctAnswers,
    };
  }

  get status(): RewardStatus {
    return this._status;
  }

  get completedAt(): Date | null {
    return this._completedAt;
  }

  get claimedAt(): Date | null {
    return this._claimedAt;
  }

  /**
   * A completed reward stays completed, so RewardCompleted is raised only once. Returns whether
   * the counts changed, so unchanged progress need not be saved.
   */
  evaluate(reward: Reward, match: FinishedMatch): boolean {
    if (this._status !== "IN_PROGRESS" || !match.countsForRewards(this._playerId)) return false;
    if (!reward.appliesTo(match)) return false;

    const counts = addCounts(this.counts, match.countsFor(this._playerId));
    this._matchesPlayed = counts.matchesPlayed;
    this._matchesWon = counts.matchesWon;
    this._correctAnswers = counts.correctAnswers;
    if (reward.isCompletedBy(counts)) {
      this.complete(reward, match);
    }
    return true;
  }

  /** Claims a completed daily quest exactly once and records its domain event. */
  claim(quest: DailyQuest, now: Date): void {
    if (this._rewardId !== quest.id) {
      throw new DomainError("CONFLICT", "Reward progress does not belong to this daily quest");
    }
    if (this._status !== "COMPLETED") {
      throw new DomainError("CONFLICT", "Only a completed, unclaimed quest can be claimed");
    }
    if (!Number.isFinite(now.getTime())) {
      throw new DomainError("CONFLICT", "Claim time must be a valid date");
    }

    this._status = "CLAIMED";
    this._claimedAt = now;
    this.recordEvent({
      type: "RewardClaimed",
      version: 1,
      occurredAt: now,
      rewardId: quest.id,
      rewardType: quest.type,
      rewardName: quest.name,
      playerId: this._playerId,
      pointsAwarded: quest.rewardPoints,
    });
  }

  pullEvents(): (RewardCompleted | RewardClaimed)[] {
    const events = this._events ?? [];
    this._events = [];
    return events;
  }

  private complete(reward: Reward, match: FinishedMatch): void {
    this._status = "COMPLETED";
    this._completedAt = match.finishedAt;
    this.recordEvent({
      type: "RewardCompleted",
      version: 1,
      occurredAt: match.finishedAt,
      rewardId: reward.id,
      rewardType: reward.type,
      rewardName: reward.name,
      playerId: this._playerId,
      matchId: match.matchId,
    });
  }

  private recordEvent(event: NewEvent<RewardCompleted | RewardClaimed>): void {
    this._events ??= [];
    this._events.push({ ...event, eventId: crypto.randomUUID() });
  }
}
