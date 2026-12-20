// Applies the SQL migrations to DATABASE_URL (Supabase). Safe to run again.
// Usage: DATABASE_URL=... npm run db:migrate
import { createPg, runMigrations } from "../src/lib/db";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Set DATABASE_URL first (Supabase > Project Settings > Database > Connection string).");
    process.exit(1);
  }
  const db = await createPg(url);
  await runMigrations(db);
  const { ensureSeed } = await import("../src/lib/db/seed");
  await ensureSeed(db);
  await db.close();
  console.log("Database is ready.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
