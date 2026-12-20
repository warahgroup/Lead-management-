import fs from "node:fs";
import path from "node:path";
import { config } from "../config";

export interface QueryResult<T> {
  rows: T[];
}

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

type Holder = { db?: Promise<Db>; override?: Db };
const g = globalThis as unknown as { __waDb?: Holder };
const holder: Holder = (g.__waDb ??= {});

function migrationsDir(): string {
  return path.join(process.cwd(), "supabase", "migrations");
}

export async function runMigrations(db: Db): Promise<void> {
  await db.exec(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const dir = migrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const done = await db.query<{ name: string }>("select name from schema_migrations");
  const applied = new Set(done.rows.map((r) => r.name));
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    await db.exec(sql);
    await db.query("insert into schema_migrations (name) values ($1) on conflict do nothing", [file]);
  }
}

export async function createPg(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url,
    max: 5,
    ssl: url.includes("localhost") ? undefined : { rejectUnauthorized: false },
  });
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await pool.query(sql, params as unknown[]);
      return { rows: r.rows as T[] };
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await pg.query<T>(sql, params as unknown[]);
      return { rows: r.rows };
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async close() {
      await pg.close();
    },
  };
}

async function init(): Promise<Db> {
  const db = config.databaseUrl ? await createPg(config.databaseUrl) : await createPglite(config.pgliteDir);
  await runMigrations(db);
  const { ensureSeed } = await import("./seed");
  await ensureSeed(db);
  // The public demo starts with a fresh database on each server start: give it sample leads.
  if (config.publicDemo) {
    const has = await db.query<{ n: number }>("select count(*)::int as n from leads");
    if ((has.rows[0]?.n ?? 0) === 0) {
      holder.override = db; // the sample code reads the database through getDb()
      try {
        const { seedSampleLeads } = await import("./sampleLeads");
        await seedSampleLeads(db);
      } catch (err) {
        console.error("Sample leads failed:", (err as Error).message);
      } finally {
        holder.override = undefined;
      }
    }
  }
  return db;
}

export async function getDb(): Promise<Db> {
  if (holder.override) return holder.override;
  if (!holder.db) {
    holder.db = init().catch((err) => {
      holder.db = undefined;
      throw err;
    });
  }
  return holder.db;
}

/** For tests: use a given database instead of the configured one. */
export function setDbForTests(db: Db | undefined): void {
  holder.override = db;
}
