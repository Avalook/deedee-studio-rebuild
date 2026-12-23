import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_posts_topic" AS ENUM('activity', 'expert', 'knowledge');
  CREATE TYPE "public"."enum__posts_v_version_topic" AS ENUM('activity', 'expert', 'knowledge');
  ALTER TABLE "posts" ADD COLUMN "topic" "enum_posts_topic" DEFAULT 'activity';
  ALTER TABLE "_posts_v" ADD COLUMN "version_topic" "enum__posts_v_version_topic" DEFAULT 'activity';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "posts" DROP COLUMN "topic";
  ALTER TABLE "_posts_v" DROP COLUMN "version_topic";
  DROP TYPE "public"."enum_posts_topic";
  DROP TYPE "public"."enum__posts_v_version_topic";`)
}
