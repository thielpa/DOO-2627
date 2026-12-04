import { Migration } from "@mikro-orm/migrations";

export class Migration20261203130000_RewardCounts extends Migration {
  override name = "Migration20261203130000_RewardCounts";

  override up(): void | Promise<void> {
    this.addSql(`alter table "reward_progress" drop column "progress";`);
    this.addSql(
      `alter table "reward_progress" add "matches_played" int not null default 0, add "matches_won" int not null default 0, add "correct_answers" int not null default 0;`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(
      `alter table "reward_progress" drop column "matches_played", drop column "matches_won", drop column "correct_answers";`,
    );
    this.addSql(`alter table "reward_progress" add "progress" int not null default 0;`);
    this.addSql(`alter table "reward_progress" alter column "progress" drop default;`);
  }
}
