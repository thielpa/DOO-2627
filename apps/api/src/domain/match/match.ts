import type { Difficulty } from "../catalog/difficulty";
import type { Language } from "../catalog/language";
import { ANSWER_GRACE_MS, type Question } from "../catalog/question";
import type { Answer } from "../catalog/question-type/answer";
import type { GameMode } from "../matchmaking/game-mode";
import { DomainError } from "../shared/domain-error";
import type { MatchEvent, NewEvent, ScoringMode } from "../shared/events";
import { type MatchState, type MatchStatus, UpcomingState } from "./match-state";
import { OverdueMatch } from "./overdue-match";
import { PlayerAnswer } from "./player-answer";
import { type ReadonlyRound, Round } from "./round";

export const QUESTIONS_PER_ROUND = 3;
const DEFAULT_ROUND_COUNT = 3;
export const DEFAULT_TURN_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export interface MatchOptions {
  roundCount?: number;
  language?: Language;
  /** How long a player has for their turn before they lose the match. */
  turnTimeoutMs?: number;
}

/**
 * Aggregate of the Match context. Players play asynchronously: per round the chooser picks
 * a category and answers first, then the opponent answers the same questions.
 */
export class Match {
  private _events?: MatchEvent[];
  /** State pattern for the match state  */
  private _state: MatchState = new UpcomingState();
  private _startedAt: Date | null = null;
  private _turnDeadline: Date | null = null;
  private _expiredBy: string | null = null;

  private constructor(
    private readonly _id: string,
    private readonly _mode: GameMode,
    private readonly _difficulty: Difficulty,
    private readonly _scoringMode: ScoringMode,
    private readonly _players: string[],
    private readonly _rounds: Round[],
    private readonly _turnTimeoutMs: number,
    private readonly _language: Language,
  ) {}

  /** Creates an UPCOMING match; nobody can play until it is started. */
  static create(
    id: string,
    players: [string, string],
    mode: GameMode,
    difficulty: Difficulty,
    scoringMode: ScoringMode,
    {
      roundCount = DEFAULT_ROUND_COUNT,
      turnTimeoutMs = DEFAULT_TURN_TIMEOUT_MS,
      language = "DE",
    }: MatchOptions = {},
  ): Match {
    if (players[0] === players[1]) {
      throw new DomainError("CONFLICT", "A player cannot play against themselves");
    }
    if (!Number.isInteger(roundCount) || roundCount < 1) {
      throw new DomainError("CONFLICT", "A match needs at least one round");
    }
    if (!Number.isInteger(turnTimeoutMs) || turnTimeoutMs < 1) {
      throw new DomainError("CONFLICT", "A turn needs a positive time limit");
    }
    // The chooser alternates, starting with the first player.
    const rounds = Array.from(
      { length: roundCount },
      (_, i) => new Round(i + 1, players[i % 2] as string),
    );
    return new Match(
      id,
      mode,
      difficulty,
      scoringMode,
      [...players],
      rounds,
      turnTimeoutMs,
      language,
    );
  }

  get id(): string {
    return this._id;
  }

  get mode(): GameMode {
    return this._mode;
  }

  get difficulty(): Difficulty {
    return this._difficulty;
  }

  get language(): Language {
    return this._language;
  }

  get scoringMode(): ScoringMode {
    return this._scoringMode;
  }

  get status(): MatchStatus {
    return this._state.status;
  }

  get players(): readonly string[] {
    return this._players;
  }

  /** Read-only, so rounds can only be changed through the match's own methods. */
  get rounds(): readonly ReadonlyRound[] {
    return this._rounds;
  }

  get startedAt(): Date | null {
    return this._startedAt;
  }

  get turnDeadline(): Date | null {
    return this._turnDeadline;
  }

  get expiredBy(): string | null {
    return this._expiredBy;
  }

  isParticipant(playerId: string): boolean {
    return this._players.includes(playerId);
  }

  opponentOf(playerId: string): string {
    this.assertParticipant(playerId);
    return this._players.find((p) => p !== playerId) as string;
  }

  isOver(): boolean {
    return this._state.isOver();
  }

  isOverdue(now: Date): boolean {
    return new OverdueMatch(now).isSatisfiedBy(this);
  }

  currentRound(): ReadonlyRound | undefined {
    return this._state.currentRound(this._rounds);
  }

  whoseTurn(): string | null {
    const round = this.currentRound();
    if (!round) return null;
    if (!round.hasAnsweredAll(round.chooserId)) return round.chooserId;
    return this.opponentOf(round.chooserId);
  }

  /** Ids of all questions already used in this match; a question is never asked twice. */
  usedQuestionIds(): string[] {
    return this._rounds.flatMap((round) => [...round.questionIds]);
  }

  start(now: Date): void {
    this._state = this._state.start();
    this._startedAt = now;
    this._turnDeadline = this.deadlineFrom(now);
    this._rounds[0]?.start();
  }

  /** Checks everything `chooseCategory` checks except the questions themselves. */
  assertCanChooseCategory(playerId: string, now: Date): void {
    this.assertParticipant(playerId);
    const round = this.requirePlayableRound(now);
    if (round.chooserId !== playerId) {
      throw new DomainError("CONFLICT", "Only the chooser of this round can pick the category");
    }
    if (round.hasCategory()) {
      throw new DomainError("CONFLICT", "The category of this round is already chosen");
    }
  }

  chooseCategory(playerId: string, categoryId: string, questionIds: string[], now: Date): void {
    this.assertCanChooseCategory(playerId, now);
    if (
      questionIds.length !== QUESTIONS_PER_ROUND ||
      new Set(questionIds).size !== questionIds.length
    ) {
      throw new DomainError("CONFLICT", `A round needs exactly ${QUESTIONS_PER_ROUND} question(s)`);
    }
    const used = new Set(this.usedQuestionIds());
    if (questionIds.some((id) => used.has(id))) {
      throw new DomainError("CONFLICT", "A question cannot be asked twice in a match");
    }
    this.requirePlayableRound(now).assignCategory(categoryId, questionIds);
  }

  /** Id of the question the player has to be shown next; checks it is their turn to answer. */
  questionToShow(playerId: string, now: Date): string {
    const round = this.requireTurnWithCategory(playerId, now);
    const questionId = round.nextQuestionIdFor(playerId);
    if (!questionId) throw new DomainError("CONFLICT", "No question left to show");
    return questionId;
  }

  /**
   * Shows the player their next question (see `questionToShow`) and starts its clock; returns
   * when it was shown. Showing it again (e.g. after a reload) does not restart the clock.
   */
  showQuestion(playerId: string, question: Question, now: Date): Date {
    if (this.questionToShow(playerId, now) !== question.id) {
      throw new DomainError("CONFLICT", "This is not your next question");
    }
    const round = this.requireCurrentRound();
    if (round.shownAt) return round.shownAt;

    round.markShown(now);
    // A question shown before the deadline can still be answered within its time limit.
    const answerableUntil = now.getTime() + question.timeLimitMs + ANSWER_GRACE_MS;
    if (this._turnDeadline && this._turnDeadline.getTime() < answerableUntil) {
      this._turnDeadline = new Date(answerableUntil);
    }
    return now;
  }

  /**
   * Records the answer to a shown question. The time needed is measured from when the question
   * was shown. The match does not look into the answer, so a new question type does not change it.
   */
  answer(playerId: string, question: Question, given: Answer | null, now: Date): PlayerAnswer {
    const round = this.requireTurnWithCategory(playerId, now);
    // Only the question that was shown can be answered: the player's next unanswered one.
    const shownAt = round.shownAt;
    if (!shownAt || round.nextQuestionIdFor(playerId) !== question.id) {
      throw new DomainError("CONFLICT", "This question has not been shown to you");
    }

    const timeNeededMs = Math.max(0, now.getTime() - shownAt.getTime());
    const accuracy = question.accuracy(given, timeNeededMs);
    const answer = new PlayerAnswer(playerId, question.id, given, timeNeededMs, accuracy);
    round.record(answer);

    if (this._players.every((p) => round.hasAnsweredAll(p))) {
      this.completeRound(round, now);
    }
    // The chooser of the next round answered last in this one, so the turn may stay with them;
    // the new round still reset their deadline.
    const nextPlayerId = this.whoseTurn();
    if (nextPlayerId !== null && nextPlayerId !== playerId) {
      this.passTurn(playerId, nextPlayerId, now);
    }
    return answer;
  }

  expireIfOverdue(now: Date): boolean {
    if (!this.isOverdue(now)) return false;
    const missedByPlayerId = this.whoseTurn() as string;
    this._state = this._state.expire();
    this._expiredBy = missedByPlayerId;
    this._turnDeadline = null;
    this.recordEvent({
      type: "MatchExpired",
      version: 1,
      occurredAt: now,
      matchId: this._id,
      playerIds: [...this._players],
      scores: this.scores(),
      missedByPlayerId,
      winnerId: this.winner(),
      difficulty: this._difficulty,
      scoringMode: this._scoringMode,
    });
    return true;
  }

  scoreOf(playerId: string): number {
    this.assertParticipant(playerId);
    return this._rounds.reduce((sum, round) => sum + round.correctCount(playerId), 0);
  }

  /**
   * The opponent's results of a round are shown once both players finished it: earlier, the
   * second player could learn from them, and the first would see a count that is not final.
   */
  visibleOpponentCorrectCount(round: ReadonlyRound, viewerId: string): number | null {
    const opponentId = this.opponentOf(viewerId);
    return this.isOver() || round.status === "COMPLETED" ? round.correctCount(opponentId) : null;
  }

  visibleOpponentScore(viewerId: string): number {
    return this._rounds.reduce(
      (sum, round) => sum + (this.visibleOpponentCorrectCount(round, viewerId) ?? 0),
      0,
    );
  }

  /**
   * The winning player, or null while the match runs or when nobody won. How the winner is
   * decided depends on how the match ended, so the delegate to state object.
   */
  winner(): string | null {
    return this._state.winner(this);
  }

  pullEvents(): MatchEvent[] {
    const events = this._events ?? [];
    this._events = [];
    return events;
  }

  private completeRound(round: Round, now: Date): void {
    round.complete();
    const nextRound = this._rounds.find((r) => r.number === round.number + 1);
    if (nextRound) {
      nextRound.start();
      this._turnDeadline = this.deadlineFrom(now);
      return;
    }
    this._state = this._state.complete();
    this._turnDeadline = null;
    this.recordEvent({
      type: "MatchCompleted",
      version: 1,
      occurredAt: now,
      matchId: this._id,
      playerIds: [...this._players],
      scores: this.scores(),
      winnerId: this.winner(),
      difficulty: this._difficulty,
      scoringMode: this._scoringMode,
    });
  }

  private passTurn(fromPlayerId: string, toPlayerId: string, now: Date): void {
    const deadline = this.deadlineFrom(now);
    this._turnDeadline = deadline;
    this.recordEvent({
      type: "TurnPassed",
      version: 1,
      occurredAt: now,
      matchId: this._id,
      fromPlayerId,
      toPlayerId,
      roundNumber: this.requireCurrentRound().number,
      deadline,
    });
  }

  private deadlineFrom(now: Date): Date {
    return new Date(now.getTime() + this._turnTimeoutMs);
  }

  private scores(): Record<string, number> {
    return Object.fromEntries(this._players.map((p) => [p, this.scoreOf(p)]));
  }

  private recordEvent(event: NewEvent<MatchEvent>): void {
    this._events ??= [];
    this._events.push({ ...event, eventId: crypto.randomUUID() });
  }

  private requireTurnWithCategory(playerId: string, now: Date): Round {
    this.assertParticipant(playerId);
    const round = this.requirePlayableRound(now);
    if (!round.hasCategory()) {
      throw new DomainError("CONFLICT", "The category of this round is not chosen yet");
    }
    if (this.whoseTurn() !== playerId) {
      throw new DomainError("CONFLICT", "It is not your turn");
    }
    return round;
  }

  private requirePlayableRound(now: Date): Round {
    const round = this.requireCurrentRound();
    // The expiry job ends the match shortly after; until then, nobody may play on.
    if (this.isOverdue(now)) {
      throw new DomainError("CONFLICT", "The turn deadline has passed");
    }
    return round;
  }

  private requireCurrentRound(): Round {
    return this._state.playableRound(this._rounds);
  }

  assertParticipant(playerId: string): void {
    if (!this.isParticipant(playerId)) {
      throw new DomainError("NOT_ALLOWED", "Player is not part of this match");
    }
  }
}
