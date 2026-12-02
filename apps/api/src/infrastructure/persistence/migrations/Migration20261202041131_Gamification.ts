import { Migration } from "@mikro-orm/migrations";

export class Migration20261202041131_Gamification extends Migration {
  override name = "Migration20261202041131_Gamification";

  override up(): void | Promise<void> {
    this.addSql(
      `create table "reward_progress" ("id" uuid not null, "player_id" uuid not null, "reward_id" varchar(255) not null, "progress" int not null, "status" varchar(255) not null, "completed_at" timestamptz null, primary key ("id"));`,
    );
    this.addSql(
      `alter table "reward_progress" add constraint "reward_progress_player_reward_unique" unique ("player_id", "reward_id");`,
    );

    this.addSql(
      `create table "score" ("id" uuid not null, "player_id" uuid not null, "match_id" uuid not null, "points" int not null, "reason" varchar(255) not null, "calculated_at" timestamptz not null, primary key ("id"));`,
    );
    this.addSql(`create index "score_match_id_index" on "score" ("match_id");`);
    this.addSql(
      `alter table "score" add constraint "score_player_match_unique" unique ("player_id", "match_id");`,
    );

    // Existing matches: friend matches are FRIENDLY, all others RANKED (as they are created now).
    this.addSql(`alter table "match" add "scoring_mode" varchar(255) not null default 'RANKED';`);
    this.addSql(`alter table "match" alter column "scoring_mode" drop default;`);
    this.addSql(`update "match" set "scoring_mode" = 'FRIENDLY' where "mode" = 'SOLO_FRIEND';`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "reward_progress" cascade;`);
    this.addSql(`drop table if exists "score" cascade;`);

    this.addSql(`alter table "match" drop column "scoring_mode";`);
  }
}
