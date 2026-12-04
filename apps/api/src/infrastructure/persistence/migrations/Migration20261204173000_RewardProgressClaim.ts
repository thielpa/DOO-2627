import { Migration } from "@mikro-orm/migrations";

export class Migration20261204173000_RewardProgressClaim extends Migration {
  override name = "Migration20261204173000_RewardProgressClaim";

  override up(): void | Promise<void> {
    this.addSql(`alter table "reward_progress" add "claimed_at" timestamptz null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "reward_progress" drop column "claimed_at";`);
  }
}
