import {
  type Badge,
  type BadgeRepository,
  NO_COUNTS,
  type RewardProgressRepository,
} from "../../../domain";

interface BadgeView {
  id: string;
  name: string;
  logo: string;
  /** The badge's condition as a goal, e.g. "Win 5 matches and Answer 50 questions correctly". */
  description: string;
}

export interface EarnedBadge extends BadgeView {
  earnedAt: Date;
}

export interface LockedBadge extends BadgeView {
  /** How close the player is to earning it, from 0 to 1. */
  progress: number;
}

export interface MyBadges {
  /** Most recently earned first. */
  earned: EarnedBadge[];
  locked: LockedBadge[];
}

export class ListMyBadges {
  constructor(
    private readonly badges: BadgeRepository,
    private readonly progresses: RewardProgressRepository,
  ) {}

  async execute(playerId: string): Promise<MyBadges> {
    const [badges, progresses] = await Promise.all([
      this.badges.all(),
      this.progresses.forPlayer(playerId),
    ]);
    const progressByReward = new Map(progresses.map((progress) => [progress.rewardId, progress]));

    const earned: EarnedBadge[] = [];
    const locked: LockedBadge[] = [];
    for (const badge of badges) {
      const progress = progressByReward.get(badge.id);
      if (progress?.completedAt) {
        earned.push({ ...viewOf(badge), earnedAt: progress.completedAt });
      } else {
        locked.push({
          ...viewOf(badge),
          progress: badge.progressOf(progress?.counts ?? NO_COUNTS),
        });
      }
    }
    earned.sort((a, b) => b.earnedAt.getTime() - a.earnedAt.getTime());
    return { earned, locked };
  }
}

function viewOf(badge: Badge): BadgeView {
  return {
    id: badge.id,
    name: badge.name,
    logo: badge.logo,
    description: badge.condition.describe(),
  };
}
