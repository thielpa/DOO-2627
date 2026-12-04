import { Migration } from "@mikro-orm/migrations";

export class Migration20261203131500_Badge extends Migration {
  override name = "Migration20261203131500_Badge";

  override up(): void | Promise<void> {
    this.addSql(
      `create table "badge" ("id" uuid not null, "name" varchar(255) not null, "logo" varchar(255) not null, "condition" jsonb not null, primary key ("id"));`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "badge" cascade;`);
  }
}
