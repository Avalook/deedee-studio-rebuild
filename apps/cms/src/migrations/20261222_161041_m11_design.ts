import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_pages_engine" AS ENUM('puck', 'grapes');
  CREATE TYPE "public"."enum__pages_v_version_engine" AS ENUM('puck', 'grapes');
  ALTER TABLE "pages" ADD COLUMN "engine" "enum_pages_engine" DEFAULT 'puck';
  ALTER TABLE "pages" ADD COLUMN "design" jsonb;
  ALTER TABLE "_pages_v" ADD COLUMN "version_engine" "enum__pages_v_version_engine" DEFAULT 'puck';
  ALTER TABLE "_pages_v" ADD COLUMN "version_design" jsonb;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "pages" DROP COLUMN "engine";
  ALTER TABLE "pages" DROP COLUMN "design";
  ALTER TABLE "_pages_v" DROP COLUMN "version_engine";
  ALTER TABLE "_pages_v" DROP COLUMN "version_design";
  DROP TYPE "public"."enum_pages_engine";
  DROP TYPE "public"."enum__pages_v_version_engine";`)
}
