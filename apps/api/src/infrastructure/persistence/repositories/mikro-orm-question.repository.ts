import { type EntityManager, raw } from "@mikro-orm/postgresql";
import { Question, type QuestionFitsRound, type QuestionRepository } from "../../../domain";

export class MikroOrmQuestionRepository implements QuestionRepository {
  constructor(private readonly em: EntityManager) {}

  pickRandom(
    specification: QuestionFitsRound,
    count: number,
  ): Promise<Question[]> {
    return this.em.find(
      Question,
      {
        categoryId: specification.categoryId,
        difficulty: specification.difficulty,
        language: specification.language,
        ...(specification.excludedQuestionIds.length > 0 && {
          id: { $nin: [...specification.excludedQuestionIds] },
        }),
      },
      { orderBy: { [raw("random()")]: "asc" }, limit: count },
    );
  }

  byIds(ids: string[]): Promise<Question[]> {
    return this.em.find(Question, { id: { $in: ids } });
  }
}
