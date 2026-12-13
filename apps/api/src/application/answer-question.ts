import {
  type Answer,
  DomainError,
  type MatchRepository,
  type QuestionRepository,
  type Verdict,
} from "../domain";
import type { EventDispatcher } from "./event-dispatcher";
import type { Transaction } from "./transaction";

export interface AnswerResult {
  verdict: Verdict;
  given: Answer | null;
  solution: Answer;
}

export class AnswerQuestion {
  constructor(
    private readonly matches: MatchRepository,
    private readonly questions: QuestionRepository,
    private readonly transaction: Transaction,
    private readonly events: EventDispatcher,
    private readonly now: () => Date,
  ) {}

  execute(
    matchId: string,
    playerId: string,
    questionId: string,
    // unknown because the client could theoretically give any invalid input that is no answer, it is parsed in readAnswer
    given: unknown,
  ): Promise<AnswerResult> {
    return this.transaction.run(async () => {
      const match = await this.matches.byIdForUpdate(matchId);
      if (!match) throw new DomainError("NOT_FOUND", "Match not found");
      const [question] = await this.questions.byIds([questionId]);
      if (!question) throw new DomainError("NOT_FOUND", "Question not found");

      // The match measures the time needed itself, so clients cannot report a faster answer.
      const answer = match.answer(playerId, question, question.readAnswer(given), this.now());
      await this.matches.save(match);
      // Answering may pass the turn or complete the match.
      await this.events.dispatch(match.pullEvents());

      return {
        verdict: answer.verdict,
        given: answer.given,
        solution: question.type.solution(),
      };
    });
  }
}
