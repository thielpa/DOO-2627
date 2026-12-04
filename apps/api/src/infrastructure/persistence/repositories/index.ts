import type { EntityManager } from "@mikro-orm/postgresql";
import type { Repositories } from "../../../application";
import { MikroOrmTransaction } from "../mikro-orm-transaction";
import { MikroOrmRewardProgressRepository } from "./gamification/mikro-orm-reward-progress.repository";
import { MikroOrmScoreRepository } from "./gamification/mikro-orm-score.repository";
import { MikroOrmCategoryRepository } from "./mikro-orm-category.repository";
import { MikroOrmFriendChallengeRepository } from "./mikro-orm-friend-challenge.repository";
import { MikroOrmLobbyRepository } from "./mikro-orm-lobby.repository";
import { MikroOrmMatchRepository } from "./mikro-orm-match.repository";
import { MikroOrmPlayerRepository } from "./mikro-orm-player.repository";
import { MikroOrmQuestionRepository } from "./mikro-orm-question.repository";
import { MikroOrmSessionRepository } from "./mikro-orm-session.repository";

export function mikroOrmRepositories(em: EntityManager): Repositories {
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
    // TODO: Register a RewardSource per kind of reward here (e.g. badges, daily quests).
    rewardSources: [],
    transaction: new MikroOrmTransaction(em),
  };
}
