import type { NewEvent, RewardCompleted } from "../shared/events";
import type { FinishedMatch } from "./finished-match";
import type { Reward } from "./reward";
import { addCounts, type RewardCounts } from "./reward-counts";

export type RewardStatus = "IN_PROGRESS" | "COMPLETED";

export class RewardProgress {
  private _events?: RewardCompleted[];

  private constructor(
    private readonly _id: string,
    private readonly _playerId: string,
    private readonly _rewardId: string,
    private _matchesPlayed: number,
    private _matchesWon: number,
    private _correctAnswers: number,
    private _status: RewardStatus,
    private _completedAt: Date | null,
  ) {}

  static start(id: string, playerId: string, rewardId: string): RewardProgress {
    return new RewardProgress(id, playerId, rewardId, 0, 0, 0, "IN_PROGRESS", null);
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

  pullEvents(): RewardCompleted[] {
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

  private recordEvent(event: NewEvent<RewardCompleted>): void {
    this._events ??= [];
    this._events.push({ ...event, eventId: crypto.randomUUID() });
  }
}
