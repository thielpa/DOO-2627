import type { NewEvent, RewardCompleted } from "../shared/events";
import type { FinishedMatch } from "./finished-match";
import type { Reward } from "./reward";

export type RewardStatus = "IN_PROGRESS" | "COMPLETED";

export class RewardProgress {
  private _events?: RewardCompleted[];

  private constructor(
    private readonly _id: string,
    private readonly _playerId: string,
    private readonly _rewardId: string,
    private _progress: number,
    private _status: RewardStatus,
    private _completedAt: Date | null,
  ) {}

  static start(id: string, playerId: string, rewardId: string): RewardProgress {
    return new RewardProgress(id, playerId, rewardId, 0, "IN_PROGRESS", null);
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

  /** What the player has achieved towards the reward's target so far. */
  get progress(): number {
    return this._progress;
  }

  get status(): RewardStatus {
    return this._status;
  }

  get completedAt(): Date | null {
    return this._completedAt;
  }

  /**
   * A completed reward stays completed, so RewardCompleted is raised only once. Returns whether
   * the progress changed, so unchanged progress need not be saved.
   */
  evaluate(reward: Reward, match: FinishedMatch): boolean {
    if (this._status !== "IN_PROGRESS" || !match.countsForRewards(this._playerId)) return false;
    const added = reward.progressFrom(match, this._playerId);
    if (added <= 0) return false;

    this._progress += added;
    if (this._progress >= reward.target) {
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
