import { Migration } from "@mikro-orm/migrations";

export class Migration20261213120000_MultilingualSupport extends Migration {
  override name = "Migration20261213120000_MultilingualSupport";

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "player" add "active_language" varchar(2) not null default 'DE';`,
    );
    this.addSql(`alter table "player" alter column "active_language" drop default;`);

    this.addSql(`alter table "category" add "language" varchar(2) not null default 'DE';`);
    this.addSql(`alter table "category" alter column "language" drop default;`);
    this.addSql(`create index "category_language_index" on "category" ("language");`);

    this.addSql(`alter table "question" add "language" varchar(2) not null default 'DE';`);
    this.addSql(`alter table "question" alter column "language" drop default;`);
    this.addSql(
      `create index "question_language_category_difficulty_index" on "question" ("language", "category_id", "difficulty");`,
    );

    this.addSql(`alter table "lobby" add "language" varchar(2) not null default 'DE';`);
    this.addSql(`alter table "lobby" alter column "language" drop default;`);
    this.addSql(
      `create index "lobby_status_mode_language_created_index" on "lobby" ("status", "mode", "language", "created_at");`,
    );

    this.addSql(`alter table "match" add "language" varchar(2) not null default 'DE';`);
    this.addSql(`alter table "match" alter column "language" drop default;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop index "lobby_status_mode_language_created_index";`);
    this.addSql(`drop index "question_language_category_difficulty_index";`);
    this.addSql(`drop index "category_language_index";`);
    this.addSql(`alter table "match" drop column "language";`);
    this.addSql(`alter table "lobby" drop column "language";`);
    this.addSql(`alter table "question" drop column "language";`);
    this.addSql(`alter table "category" drop column "language";`);
    this.addSql(`alter table "player" drop column "active_language";`);
  }
}
