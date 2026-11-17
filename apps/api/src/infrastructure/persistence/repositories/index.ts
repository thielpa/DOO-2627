import type { EntityManager } from "@mikro-orm/postgresql";
import { BadgeRewardSource, type Repositories } from "../../../application";
import { MikroOrmTransaction } from "../mikro-orm-transaction";
import { MikroOrmBadgeRepository } from "./gamification/mikro-orm-badge.repository";
import { MikroOrmDailyQuestRepository } from "./gamification/mikro-orm-daily-quest.repository";
import { MikroOrmLeaderboardQuery } from "./gamification/mikro-orm-leaderboard.query";
import { MikroOrmRewardProgressRepository } from "./gamification/mikro-orm-reward-progress.repository";
import { MikroOrmScoreRepository } from "./gamification/mikro-orm-score.repository";
import { MikroOrmCategoryRepository } from "./mikro-orm-category.repository";
import { MikroOrmFriendChallengeRepository } from "./mikro-orm-friend-challenge.repository";
import { MikroOrmLobbyRepository } from "./mikro-orm-lobby.repository";
import { MikroOrmMatchRepository } from "./mikro-orm-match.repository";
import { MikroOrmNotificationRepository } from "./mikro-orm-notification.repository";
import { MikroOrmPlayerRepository } from "./mikro-orm-player.repository";
import { MikroOrmQuestionRepository } from "./mikro-orm-question.repository";
import { MikroOrmSessionRepository } from "./mikro-orm-session.repository";

export function mikroOrmRepositories(em: EntityManager): Repositories {
  const badges = new MikroOrmBadgeRepository(em);
  const transaction = new MikroOrmTransaction(em);
  return {
    categories: new MikroOrmCategoryRepository(em),
    questions: new MikroOrmQuestionRepository(em),
    lobbies: new MikroOrmLobbyRepository(em),
    matches: new MikroOrmMatchRepository(em),
    players: new MikroOrmPlayerRepository(em),
    sessions: new MikroOrmSessionRepository(em),
    friendChallenges: new MikroOrmFriendChallengeRepository(em),
    // Gamification
    scores: new MikroOrmScoreRepository(em),
    rewardProgresses: new MikroOrmRewardProgressRepository(em),
    dailyQuests: new MikroOrmDailyQuestRepository(em),
    badges,
    leaderboard: new MikroOrmLeaderboardQuery(em),
    // Register a RewardSource per kind of reward here (badges; later e.g. daily quests).
    rewardSources: [new BadgeRewardSource(badges)],
    notifications: new MikroOrmNotificationRepository(em),
    transaction,
  };
}
