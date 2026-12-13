import type { Language } from "./language";

export class Category {
  constructor(
    readonly id: string,
    readonly name: string,
    readonly language: Language = "DE",
  ) {}
}
