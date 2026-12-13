import {
  DomainError,
  type MatchRepository,
  type QuestionRepository,
  type QuestionTypeView,
} from "../domain";
import type { Transaction } from "./transaction";

/** Without the solution, so the player cannot read it from the response before answering. */
export type QuestionView = {
  id: string;
  text: string;
  timeLimitMs: number;
  // Measured from when the question was first shown, so a reload does not reset the clock.
  remainingMs: number;
} & QuestionTypeView;

export class ShowQuestion {
  constructor(
    private readonly matches: MatchRepository,
    private readonly questions: QuestionRepository,
    private readonly transaction: Transaction,
    private readonly now: () => Date,
  ) {}

  execute(matchId: string, playerId: string): Promise<QuestionView> {
    return this.transaction.run(async () => {
      const match = await this.matches.byIdForUpdate(matchId);
      if (!match) throw new DomainError("NOT_FOUND", "Match not found");
      const now = this.now();
      const [question] = await this.questions.byIds([match.questionToShow(playerId, now)]);
      if (!question) throw new DomainError("NOT_FOUND", "Question not found");
      const shownAt = match.showQuestion(playerId, question, now);
      await this.matches.save(match);

      return {
        id: question.id,
        text: question.text,
        timeLimitMs: question.timeLimitMs,
        remainingMs: question.remainingMs(shownAt, now),
        ...question.type.view(),
      };
    });
  }
}
