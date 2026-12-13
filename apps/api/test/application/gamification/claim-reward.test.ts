import { describe, expect, it } from "bun:test";
import { ClaimReward } from "../../../src/application/gamification/daily-quest/claim-reward";
import type { Transaction } from "../../../src/application/transaction";
import { Transactional } from "../../../src/application/transactional";
import {
  type DailyQuestRepository,
  type DomainEvent,
  FinishedMatch,
  RankedScoring,
  RewardProgress,
  type RewardProgressRepository,
  type Score,
} from "../../../src/domain";
import { DailyQuest } from "../../../src/domain/gamification/quest/daily-quest";

const now = new Date("2026-03-10T20:00:00.000Z");
const playerId = "00000000-0000-4000-8000-000000000001";
const otherPlayerId = "00000000-0000-4000-8000-000000000002";

function cloneProgress(progress: RewardProgress): RewardProgress {
  return Object.assign(Object.create(Object.getPrototypeOf(progress)), progress);
}

function setUp({ completed = true, failScoreSave = false } = {}) {
  const quest = DailyQuest.create(
    "00000000-0000-4000-8000-000000000101",
    "WIN_MATCHES",
    "2026-03-10",
  );
  const progress = RewardProgress.start("progress-1", playerId, quest.id);
  if (completed) {
    progress.evaluate(
      quest,
      new FinishedMatch(
        "match-1",
        "COMPLETED",
        "EASY",
        new RankedScoring(),
        [playerId, otherPlayerId],
        { [playerId]: 1, [otherPlayerId]: 0 },
        playerId,
        null,
        new Date("2026-03-10T18:00:00.000Z"),
      ),
    );
  }
  // The match-completion handler already dispatched the completion event before a claim.
  progress.pullEvents();
  const progressById = new Map([[progress.id, progress]]);
  const dailyQuests: DailyQuestRepository = {
    lockPlayerOnDate: async () => {},
    forPlayerOn: async () => [quest],
    byIdForPlayer: async (id, ownerId) => (id === quest.id && ownerId === playerId ? quest : null),
    saveForPlayerOn: async () => {},
  };
  const rewardProgresses: RewardProgressRepository = {
    lockPlayer: async () => {},
    forPlayer: async (ownerId) =>
      [...progressById.values()].filter((entry) => entry.playerId === ownerId).map(cloneProgress),
    save: async (...entries) => {
      for (const entry of entries) progressById.set(entry.id, cloneProgress(entry));
    },
  };
  const scores: Score[] = [];
  const scoreRepository = {
    existsForMatch: async () => false,
    forPlayerInMatch: async () => null,
    totalPointsOf: async () => 0,
    save: async (score: Score) => {
      if (failScoreSave) throw new Error("score persistence failed");
      scores.push(score);
    },
  };
  const events: DomainEvent[] = [];

  const snapshot = () => ({
    progresses: [...progressById.values()].map(cloneProgress),
    scoreCount: scores.length,
    eventCount: events.length,
  });
  const restore = (before: ReturnType<typeof snapshot>) => {
    progressById.clear();
    for (const entry of before.progresses) progressById.set(entry.id, entry);
    scores.length = before.scoreCount;
    events.length = before.eventCount;
  };
  let tail = Promise.resolve();
  const transaction: Transaction = {
    run: async <T>(work: () => Promise<T>): Promise<T> => {
      let release!: () => void;
      const previous = tail;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      const before = snapshot();
      try {
        return await work();
      } catch (error) {
        restore(before);
        throw error;
      } finally {
        release();
      }
    },
  };
  const claimReward = new Transactional(
    new ClaimReward(
      dailyQuests,
      rewardProgresses,
      scoreRepository,
      { dispatch: async (raised) => void events.push(...raised) },
      () => now,
    ),
    transaction,
  );

  return { claimReward, events, progressById, quest, scores };
}

describe("ClaimReward", () => {
  it("claims a completed quest, awards the configured score, and emits RewardClaimed", async () => {
    const { claimReward, events, progressById, quest, scores } = setUp();

    const result = await claimReward.execute(playerId, quest.id);

    expect(result).toMatchObject({
      questId: quest.id,
      status: "CLAIMED",
      pointsAwarded: 30,
      claimedAt: now,
    });
    expect(scores).toHaveLength(1);
    expect(scores[0]).toMatchObject({
      playerId,
      matchId: null,
      points: 30,
      reason: "REWARD_CLAIMED",
      calculatedAt: now,
    });
    expect(progressById.get("progress-1")?.status).toBe("CLAIMED");
    expect(progressById.get("progress-1")?.claimedAt).toEqual(now);
    expect(events).toEqual([
      expect.objectContaining({
        type: "RewardClaimed",
        rewardId: quest.id,
        rewardType: "DAILY_QUEST",
        rewardName: "Win 1 match",
        playerId,
        pointsAwarded: 30,
        occurredAt: now,
      }),
    ]);
  });

  it("rejects a claim before the quest is complete", async () => {
    const { claimReward, quest, scores } = setUp({ completed: false });

    await expect(claimReward.execute(playerId, quest.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(scores).toHaveLength(0);
  });

  it("does not reveal or claim another player's quest", async () => {
    const { claimReward, quest, scores } = setUp();

    await expect(claimReward.execute(otherPlayerId, quest.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(scores).toHaveLength(0);
  });

  it("rejects duplicate claims", async () => {
    const { claimReward, quest, scores } = setUp();
    await claimReward.execute(playerId, quest.id);

    await expect(claimReward.execute(playerId, quest.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(scores).toHaveLength(1);
  });

  it("allows exactly one winner for concurrent claims", async () => {
    const { claimReward, events, quest, scores } = setUp();

    const results = await Promise.allSettled([
      claimReward.execute(playerId, quest.id),
      claimReward.execute(playerId, quest.id),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(scores).toHaveLength(1);
    expect(events.filter((event) => event.type === "RewardClaimed")).toHaveLength(1);
  });

  it("rolls back the claimed state and score when score persistence fails", async () => {
    const { claimReward, events, progressById, quest, scores } = setUp({ failScoreSave: true });

    await expect(claimReward.execute(playerId, quest.id)).rejects.toThrow(
      "score persistence failed",
    );

    expect(progressById.get("progress-1")?.status).toBe("COMPLETED");
    expect(progressById.get("progress-1")?.claimedAt).toBeNull();
    expect(scores).toHaveLength(0);
    expect(events).toHaveLength(0);
  });
});
