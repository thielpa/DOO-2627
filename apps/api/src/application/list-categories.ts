import type { CategoryRepository, Language } from "../domain";

export interface CategoryView {
  id: string;
  name: string;
}

export class ListCategories {
  constructor(private readonly categories: CategoryRepository) {}

  async execute(language: Language = "DE"): Promise<CategoryView[]> {
    const categories = await this.categories.forLanguage(language);
    return categories.map(({ id, name }) => ({ id, name }));
  }
}
