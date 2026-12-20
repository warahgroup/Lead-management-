// Fills the demo shop with sample leads so the screens can be tried.
// Demo database only. Stop the dev server first (the built-in database allows one user).
import { config } from "../src/lib/config";
import { createPglite, runMigrations, setDbForTests } from "../src/lib/db";
import { ensureSeed } from "../src/lib/db/seed";
import { seedSampleLeads } from "../src/lib/db/sampleLeads";

async function main() {
  if (!config.demo || config.databaseUrl) throw new Error("demo:leads only runs on the demo database (no DATABASE_URL).");
  const db = await createPglite(config.pgliteDir);
  await runMigrations(db);
  await ensureSeed(db);
  setDbForTests(db);
  await seedSampleLeads(db);
  console.log("Sample leads added to the demo shop.");
  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
