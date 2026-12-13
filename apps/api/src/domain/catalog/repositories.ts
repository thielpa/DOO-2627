import type { Category } from "./category";
import type { Language } from "./language";
import type { Question } from "./question";
import type { QuestionFitsRound } from "./question-fits-round";

export interface QuestionRepository {
  pickRandom(specification: QuestionFitsRound, count: number): Promise<Question[]>;
  byIds(ids: string[]): Promise<Question[]>;
}

export interface CategoryRepository {
  forLanguage(language: Language): Promise<Category[]>;
}
