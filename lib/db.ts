import path from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import { SCHEMA } from "./schema";

export type Row = Record<string, any>;
export interface Sql {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}
export interface Db extends Sql {
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
}

/** Postgres when DATABASE_URL is set, otherwise embedded Postgres (PGlite). Both run the same SQL. */
async function connect(): Promise<Db & { exec(text: string): Promise<void> }> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 5 });
    return {
      query: async (t, p) => (await pool.query(t, p as any[])).rows as any,
      exec: async (t) => void (await pool.query(t)),
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query("BEGIN");
          const out = await fn({ query: async (t, p) => (await c.query(t, p as any[])).rows as any });
          await c.query("COMMIT");
          return out;
        } catch (e) {
          await c.query("ROLLBACK");
          throw e;
        } finally {
          c.release();
        }
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (dir !== "memory") mkdirSync(dir, { recursive: true });
  const lite = dir === "memory" ? new PGlite() : new PGlite(dir);
  return {
    query: async (t, p) => (await lite.query(t, p as any[])).rows as any,
    exec: async (t) => void (await lite.exec(t)),
    tx: (fn) => lite.transaction((t) => fn({ query: async (q, p) => (await t.query(q, p as any[])).rows as any })) as any,
  };
}

async function init(): Promise<Db> {
  const db = await connect();
  // The lock stops two cold starts from creating the schema at the same time.
  await db.exec(`SELECT pg_advisory_xact_lock(72610); ${SCHEMA}`);
  await seed(db);
  return db;
}

/** Loads the Twiggy dataset once. Safe to call from several processes at the same time. */
async function seed(db: Db) {
  const [have] = await db.query("SELECT (SELECT count(*) FROM restaurants)::int r, (SELECT count(*) FROM dishes)::int d");
  if (have!.r >= 120 && have!.d >= 3000) return;
  const read = (f: string) => readFileSync(path.join(process.cwd(), "data", f), "utf8");
  await db.query(
    `INSERT INTO restaurants SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS x(id text, name text, city text, cuisine text, description text, lat float8, lng float8, rating float8, open_hours text, is_open boolean, price_band int)
     ON CONFLICT (id) DO NOTHING`, [read("restaurants.json")]);
  await db.query(
    `INSERT INTO dishes SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS x(id text, restaurant_id text, name text, veg_type text, jain_friendly boolean, spice_level int, allergens jsonb, price int, prep_minutes int, rating float8)
     ON CONFLICT (id) DO NOTHING`, [read("dishes.json")]);
}

// One connection per process, even when Next.js bundles this module into several routes.
const g = globalThis as unknown as { __twiggyDb?: Promise<Db> };
export function getDb(): Promise<Db> {
  g.__twiggyDb ??= init().catch((e) => {
    g.__twiggyDb = undefined;
    throw e;
  });
  return g.__twiggyDb;
}
