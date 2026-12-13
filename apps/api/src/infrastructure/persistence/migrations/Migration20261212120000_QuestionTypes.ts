import { Migration } from "@mikro-orm/migrations";

// A question's options and time limit move into its question type; existing questions become
// multiple choice.
// Answers already stored in matches keep their old shape: the app is not deployed, so
// `bun run seed --reset` starts over instead of converting them.
export class Migration20261212120000_QuestionTypes extends Migration {
  override name = "Migration20261212120000_QuestionTypes";

  override up(): void | Promise<void> {
    this.addSql(`alter table "question" add column "type" jsonb null;`);
    this.addSql(
      `update "question" set "type" = jsonb_build_object('kind', 'MULTIPLE_CHOICE', 'options', "options");`,
    );
    this.addSql(`alter table "question" alter column "type" set not null;`);
    this.addSql(`alter table "question" drop column "options";`);
    this.addSql(`alter table "question" drop column "time_limit_ms";`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "question" add column "time_limit_ms" int not null default 10000;`);
    this.addSql(`alter table "question" add column "options" jsonb null;`);
    this.addSql(`update "question" set "options" = coalesce("type" -> 'options', '[]'::jsonb);`);
    this.addSql(`alter table "question" alter column "options" set not null;`);
    this.addSql(`alter table "question" drop column "type";`);
  }
}
