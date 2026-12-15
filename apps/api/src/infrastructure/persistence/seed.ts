import { MikroORM } from "@mikro-orm/postgresql";
import {
  AnswerOption,
  Badge,
  Category,
  Lobby,
  Match,
  MultipleChoice,
  Question,
  type QuestionType,
  TextEntry,
  WordOrder,
} from "../../domain";
import config from "./mikro-orm.config";
import { badgesToSeed } from "./seed-badges";
import { catalog } from "./seed-catalog";

function shuffle<T>(items: T[]): T[] {
  return items
    .map((item) => ({ item, key: Math.random() }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

// `--reset` replaces the catalog. Running matches point to the old questions, so they are
// deleted as well.
const shouldReset = process.argv.includes("--reset");

const orm = await MikroORM.init(config);
const em = orm.em.fork();

if (shouldReset) {
  await em.nativeDelete(Lobby, {});
  await em.nativeDelete(Match, {});
  await em.nativeDelete(Question, {});
  await em.nativeDelete(Category, {});
  console.log("Deleted lobbies, matches and the question catalog.");
}

const existingCategories = await em.find(Category, { id: { $in: catalog.map(({ id }) => id) } });
const existingCategoryIds = new Set(existingCategories.map(({ id }) => id));
let seededCategories = 0;
for (const { id, name, language, multipleChoice, textEntry, wordOrder } of catalog) {
  if (!existingCategoryIds.has(id)) {
    const question = (text: string, type: QuestionType) =>
      new Question(crypto.randomUUID(), id, text, "EASY", type, language);

    em.persist(new Category(id, name, language));
    for (const [text, correct, ...wrong] of multipleChoice) {
      const options = shuffle([
        new AnswerOption(crypto.randomUUID(), correct, true),
        ...wrong.map((option) => new AnswerOption(crypto.randomUUID(), option, false)),
      ]);
      em.persist(question(text, new MultipleChoice(options)));
    }
    for (const { text, accepted } of textEntry) {
      em.persist(question(text, new TextEntry(accepted)));
    }
    for (const { text, sentence } of wordOrder) {
      em.persist(question(text, new WordOrder(sentence.split(" "))));
    }
    seededCategories += 1;
  }
}
await em.flush();
console.log(`Seeded ${seededCategories} categories (${existingCategoryIds.size} existed already).`);

// Badges are seeded on their own, only the missing ones, so `--reset` leaves them (and the
// progress players made towards them) alone.
const existingBadges = await em.find(Badge, { id: { $in: badgesToSeed.map((badge) => badge.id) } });
const existingIds = new Set(existingBadges.map((badge) => badge.id));
const missingBadges = badgesToSeed.filter((badge) => !existingIds.has(badge.id));
for (const badge of missingBadges) em.persist(badge);
await em.flush();
console.log(`Seeded ${missingBadges.length} badges (${existingIds.size} existed already).`);

await orm.close();
