import type { EntityManager } from "@mikro-orm/postgresql";
import { Category, type CategoryRepository, type Language } from "../../../domain";

export class MikroOrmCategoryRepository implements CategoryRepository {
  // The global EntityManager resolves to the current request/transaction fork on every call.
  constructor(private readonly em: EntityManager) {}

  forLanguage(language: Language): Promise<Category[]> {
    return this.em.find(Category, { language }, { orderBy: { name: "asc" } });
  }
}
