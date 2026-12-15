import {
  createUseCases,
  type Leaderboard,
  type LeaderboardQuery,
  type Repositories,
  type UseCaseOptions,
} from "../../src/application";
import { BadgeRewardSource } from "../../src/application/gamification/badge/badge-reward-source";
import type { PasswordHasher } from "../../src/application/password-hasher";
import type {
  Badge,
  BadgeRepository,
  Category,
  CategoryRepository,
  DailyQuest,
  DailyQuestRepository,
  Difficulty,
  FriendChallenge,
  FriendChallengeRepository,
  GamificationEvent,
  Language,
  ListOptions,
  Lobby,
  LobbyRepository,
  Match,
  MatchEvent,
  MatchRepository,
  Notification,
  NotificationRepository,
  OpenLobbyFor,
  OverdueMatch,
  Player,
  PlayerRepository,
  Question,
  QuestionFitsRound,
  QuestionRepository,
  RewardProgress,
  RewardProgressRepository,
  RewardSource,
  Score,
  ScoreRepository,
  SearchingLobbyOf,
  Session,
  SessionRepository,
} from "../../src/domain";
import { DomainError } from "../../src/domain";
import { InProcessEventDispatcher } from "../../src/infrastructure/events/in-process-event-dispatcher";

export class InMemoryCategoryRepository implements CategoryRepository {
  constructor(private readonly categories: Category[]) {}

  async forLanguage(language: Language) {
    return this.categories.filter((category) => category.language === language);
  }
}

export class InMemoryQuestionRepository implements QuestionRepository {
  constructor(private readonly questions: Question[]) {}

  async pickRandom(specification: QuestionFitsRound, count: number) {
    return this.questions
      .filter((question) => specification.isSatisfiedBy(question))
      .sort(() => Math.random() - 0.5)
      .slice(0, count);
  }

  async byIds(ids: string[]) {
    return this.questions.filter((q) => ids.includes(q.id));
  }
}

export class InMemoryLobbyRepository implements LobbyRepository {
  private readonly lobbies = new Map<string, Lobby>();

  // Tests run one request at a time, so there is nothing to serialize.
  async lockMatchmaking() {}

  async byId(id: string) {
    return this.lobbies.get(id) ?? null;
  }

  async findOpenFor(specification: OpenLobbyFor) {
    return [...this.lobbies.values()].find((lobby) => specification.isSatisfiedBy(lobby)) ?? null;
  }

  async findSearchingBy(specification: SearchingLobbyOf) {
    return [...this.lobbies.values()].find((lobby) => specification.isSatisfiedBy(lobby)) ?? null;
  }

  async save(lobby: Lobby) {
    this.lobbies.set(lobby.id, lobby);
  }
}

export class InMemoryMatchRepository implements MatchRepository {
  private readonly matches = new Map<string, Match>();

  async byId(id: string) {
    return this.matches.get(id) ?? null;
  }

  // Tests run one request at a time, so there is nothing to lock.
  async byIdForUpdate(id: string) {
    return this.byId(id);
  }

  async forPlayer(playerId: string) {
    return [...this.matches.values()].filter((m) => m.isParticipant(playerId));
  }

  async findIdsSatisfying(spec: OverdueMatch) {
    return [...this.matches.values()].filter((m) => spec.isSatisfiedBy(m)).map((m) => m.id);
  }

  async save(match: Match) {
    this.matches.set(match.id, match);
  }
}

export class InMemoryPlayerRepository implements PlayerRepository {
  private readonly players = new Map<string, Player>();

  async byId(id: string) {
    return this.players.get(id) ?? null;
  }

  async byIds(ids: readonly string[]) {
    return [...this.players.values()].filter((player) => ids.includes(player.id));
  }

  async byUsername(username: string) {
    const normalizedUsername = username.toLowerCase();
    return (
      [...this.players.values()].find(
        (player) => player.username.toLowerCase() === normalizedUsername,
      ) ?? null
    );
  }

  async save(player: Player) {
    const existing = await this.byUsername(player.username);
    if (existing && existing.id !== player.id) {
      throw new DomainError("CONFLICT", "A Player with this username already exists");
    }
    this.players.set(player.id, player);
  }
}

export class InMemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<string, Session>();

  async byTokenDigest(tokenDigest: string) {
    return this.sessions.get(tokenDigest) ?? null;
  }

  async save(session: Session) {
    this.sessions.set(session.tokenDigest, session);
  }
}

export class InMemoryFriendChallengeRepository implements FriendChallengeRepository {
  private readonly challenges = new Map<string, FriendChallenge>();

  async byId(id: string) {
    return this.challenges.get(id) ?? null;
  }

  async byIdForUpdate(id: string) {
    return this.byId(id);
  }

  async pendingBetween(challengerPlayerId: string, challengedPlayerId: string) {
    return (
      [...this.challenges.values()].find(
        (challenge) =>
          ((challenge.challengerPlayerId === challengerPlayerId &&
            challenge.challengedPlayerId === challengedPlayerId) ||
            (challenge.challengerPlayerId === challengedPlayerId &&
              challenge.challengedPlayerId === challengerPlayerId)) &&
          challenge.status === "PENDING",
      ) ?? null
    );
  }

  async pendingForChallenged(playerId: string) {
    return [...this.challenges.values()]
      .filter(
        (challenge) => challenge.challengedPlayerId === playerId && challenge.status === "PENDING",
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async forChallenger(playerId: string) {
    return [...this.challenges.values()]
      .filter((challenge) => challenge.challengerPlayerId === playerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async save(challenge: FriendChallenge) {
    this.challenges.set(challenge.id, challenge);
  }
}

// Gamification

export class InMemoryScoreRepository implements ScoreRepository {
  readonly scores: Score[] = [];

  async existsForMatch(matchId: string) {
    return this.scores.some((score) => score.matchId === matchId);
  }

  async forPlayerInMatch(playerId: string, matchId: string) {
    return (
      this.scores.find((score) => score.playerId === playerId && score.matchId === matchId) ?? null
    );
  }

  async totalPointsOf(playerId: string) {
    return this.scores
      .filter((score) => score.playerId === playerId)
      .reduce((sum, score) => sum + score.points, 0);
  }

  async save(score: Score) {
    // Like the unique index on (player, match) in the database.
    // PostgreSQL permits multiple rows with NULL match IDs under this unique constraint.
    if (score.matchId !== null && (await this.forPlayerInMatch(score.playerId, score.matchId))) {
      throw new Error("The player already has a score for this match");
    }
    this.scores.push(score);
  }
}

export class InMemoryRewardProgressRepository implements RewardProgressRepository {
  private readonly progresses = new Map<string, RewardProgress>();
  /** Players whose progress was locked; tests run one request at a time, so nothing waits. */
  readonly lockedPlayerIds: string[] = [];
  /** How many progresses each `save` call wrote. */
  readonly savedBatchSizes: number[] = [];

  async lockPlayer(playerId: string) {
    this.lockedPlayerIds.push(playerId);
  }

  async forPlayer(playerId: string) {
    return [...this.progresses.values()].filter((p) => p.playerId === playerId);
  }

  async save(...progresses: RewardProgress[]) {
    this.savedBatchSizes.push(progresses.length);
    for (const progress of progresses) this.progresses.set(progress.id, progress);
  }
}

export class InMemoryBadgeRepository implements BadgeRepository {
  constructor(private readonly badges: Badge[] = []) {}

  async all() {
    return [...this.badges];
  }

  async save(badge: Badge) {
    const index = this.badges.findIndex((b) => b.id === badge.id);
    if (index === -1) this.badges.push(badge);
    else this.badges[index] = badge;
  }
}

export class InMemoryDailyQuestRepository implements DailyQuestRepository {
  private readonly sets = new Map<string, DailyQuest[]>();

  async lockPlayerOnDate() {}

  async forPlayerOn(playerId: string, validOn: string) {
    return [...(this.sets.get(`${playerId}:${validOn}`) ?? [])];
  }

  async byIdForPlayer(id: string, playerId: string) {
    return (
      [...this.sets.entries()]
        .filter(([key]) => key.startsWith(`${playerId}:`))
        .flatMap(([, quests]) => quests)
        .find((quest) => quest.id === id) ?? null
    );
  }

  async saveForPlayerOn(playerId: string, validOn: string, quests: readonly DailyQuest[]) {
    const key = `${playerId}:${validOn}`;
    const existing = this.sets.get(key) ?? [];
    const types = new Set(existing.map((quest) => quest.questType));
    if (quests.some((quest) => types.has(quest.questType))) {
      throw new DomainError(
        "CONFLICT",
        "A daily quest type already exists for this player and date",
      );
    }
    this.sets.set(key, [...existing, ...quests]);
  }
}

/** Same ranking as the SQL query: equal points share a rank, ties are listed by username. */
export class InMemoryLeaderboardQuery implements LeaderboardQuery {
  constructor(
    private readonly scores: InMemoryScoreRepository,
    private readonly players: PlayerRepository,
  ) {}

  async read(playerId: string, topSize: number): Promise<Leaderboard> {
    const totals = new Map<string, number>();
    for (const score of this.scores.scores) {
      totals.set(score.playerId, (totals.get(score.playerId) ?? 0) + score.points);
    }
    const entries = await Promise.all(
      [...totals].map(async ([id, points]) => ({
        playerId: id,
        username: (await this.players.byId(id))?.username ?? "",
        points,
      })),
    );
    const ranked = entries
      .sort(
        (a, b) =>
          b.points - a.points || a.username.toLowerCase().localeCompare(b.username.toLowerCase()),
      )
      .map((entry) => ({
        ...entry,
        rank: 1 + entries.filter((other) => other.points > entry.points).length,
      }));
    const mine = ranked.find((entry) => entry.playerId === playerId);
    return {
      top: ranked.slice(0, topSize).map(({ rank, playerId, username, points }) => ({
        rank,
        playerId,
        username,
        points,
      })),
      me: mine ? { rank: mine.rank, points: mine.points } : null,
    };
  }
}

export class InMemoryNotificationRepository implements NotificationRepository {
  private readonly notifications = new Map<string, Notification>();

  async save(notification: Notification) {
    this.notifications.set(notification.id, notification);
  }

  async addIfAbsent(notification: Notification) {
    const exists = [...this.notifications.values()].some(
      (n) => n.eventId === notification.eventId && n.recipientId === notification.recipientId,
    );
    if (!exists) this.notifications.set(notification.id, notification);
    return !exists;
  }

  async byIdForRecipient(id: string, recipientId: string) {
    const found = this.notifications.get(id);
    return found && found.recipientId === recipientId ? found : null;
  }

  private visibleFor(recipientId: string) {
    return [...this.notifications.values()].filter(
      (n) => n.recipientId === recipientId && n.isVisibleInApp(),
    );
  }

  async listForRecipient(recipientId: string, { after, limit }: ListOptions) {
    const position = (n: Notification) => ({ at: n.visibleAt()?.getTime() ?? 0, id: n.id });
    const compare = (a: Notification, b: Notification) => {
      const pa = position(a);
      const pb = position(b);
      return pa.at - pb.at || (pa.id < pb.id ? -1 : pa.id > pb.id ? 1 : 0);
    };
    const matching = this.visibleFor(recipientId)
      .filter((n) => {
        if (!after) return true;
        const p = position(n);
        const t = after.visibleAt.getTime();
        return p.at > t || (p.at === t && p.id > after.id);
      })
      .sort(compare);
    // Incremental: the oldest `limit` after the cursor; initial: the newest `limit`. Newest first.
    const page = after ? matching.slice(0, limit) : matching.slice(-limit);
    return page.reverse();
  }

  async unreadCount(recipientId: string) {
    return this.visibleFor(recipientId).filter((n) => !n.readAt).length;
  }

  async claimPendingDeliveries(limit: number) {
    return [...this.notifications.values()]
      .flatMap((notification) =>
        notification.deliveries
          .filter((delivery) => delivery.status === "PENDING")
          .map((delivery) => ({ notification, delivery })),
      )
      .slice(0, limit);
  }
}

/** Use cases on in-memory repositories; `events` records every dispatched event. */
export function inMemoryUseCases(
  categories: Category[] = [],
  questions: Question[] = [],
  options: UseCaseOptions = {},
  rewardSources: RewardSource[] = [],
  badges: Badge[] = [],
) {
  const badgeRepository = new InMemoryBadgeRepository(badges);
  const matches = new InMemoryMatchRepository();
  const scores = new InMemoryScoreRepository();
  const rewardProgresses = new InMemoryRewardProgressRepository();
  const dailyQuests = new InMemoryDailyQuestRepository();
  const players = new InMemoryPlayerRepository();
  const repositories: Repositories = {
    categories: new InMemoryCategoryRepository(categories),
    questions: new InMemoryQuestionRepository(questions),
    lobbies: new InMemoryLobbyRepository(),
    matches,
    players,
    sessions: new InMemorySessionRepository(),
    friendChallenges: new InMemoryFriendChallengeRepository(),
    scores,
    badges: badgeRepository,
    leaderboard: new InMemoryLeaderboardQuery(scores, players),
    rewardProgresses,
    dailyQuests,
    rewardSources: [...rewardSources, new BadgeRewardSource(badgeRepository)],
    notifications: new InMemoryNotificationRepository(),
    transaction: { run: (work) => work() },
  };
  const passwordHasher: PasswordHasher = {
    hash: async (plaintext) => `test-hash:${plaintext}`,
    verify: async (plaintext, hash) => hash === `test-hash:${plaintext}`,
  };
  const dispatcher = new InProcessEventDispatcher<MatchEvent | GamificationEvent>();
  const events: (MatchEvent | GamificationEvent)[] = [];
  for (const type of [
    "TurnPassed",
    "MatchCompleted",
    "MatchExpired",
    "RewardCompleted",
    "RewardClaimed",
  ] as const) {
    dispatcher.subscribe(type, (event) => {
      events.push(event);
    });
  }
  // As in main.ts.
  const useCases = createUseCases(repositories, passwordHasher, dispatcher, options);
  // As in main.ts.
  dispatcher.subscribe("MatchCompleted", useCases.gamificationEventHandlers.MatchCompleted);
  dispatcher.subscribe("MatchExpired", useCases.gamificationEventHandlers.MatchExpired);
  dispatcher.subscribe("TurnPassed", useCases.notificationEventHandlers.TurnPassed);
  dispatcher.subscribe("MatchCompleted", useCases.notificationEventHandlers.MatchCompleted);
  dispatcher.subscribe("MatchExpired", useCases.notificationEventHandlers.MatchExpired);
  return {
    useCases,
    matches,
    scores,
    rewardProgresses,
    dailyQuests,
    events,
  };
}
