import { Migration } from "@mikro-orm/migrations";

export class Migration20261204154838_RewardClaim extends Migration {
  override name = "Migration20261204154838_RewardClaim";

  override up(): void | Promise<void> {
    this.addSql(`alter table "score" alter column "match_id" drop not null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "score" alter column "match_id" set not null;`);
  }
}
