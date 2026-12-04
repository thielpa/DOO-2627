import { Migration } from "@mikro-orm/migrations";

export class Migration20261204170000_DailyQuest extends Migration {
  override name = "Migration20261204170000_DailyQuest";

  override up(): void | Promise<void> {
    this.addSql(
      `create table "daily_quest" ("id" uuid not null, "player_id" uuid not null, "valid_on" date not null, "quest_type" varchar(32) not null, constraint "daily_quest_pkey" primary key ("id"));`,
    );
    this.addSql(
      `alter table "daily_quest" add constraint "daily_quest_player_date_type_unique" unique ("player_id", "valid_on", "quest_type");`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table "daily_quest";`);
  }
}
