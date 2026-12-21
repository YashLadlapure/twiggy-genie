import { SCHEMA_SQL } from "./schema";
import restaurantsJson from "@/data/restaurants.json";
import dishesJson from "@/data/dishes.json";

/**
 * A tiny database layer: one `query` function and one `tx` helper.
 *
 * - Production: Postgres over `pg` (Neon free tier), from DATABASE_URL.
 * - Local dev with no DATABASE_URL: embedded PGlite (real Postgres in WASM) stored in .data/.
 * - Tests: DATABASE_URL=memory:// gives an in-memory PGlite.
 *
 * Plain SQL keeps every query visible; there is no ORM to explain.
 */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

interface Driver extends Queryable {
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
}

async function createDriver(): Promise<Driver> {
  const url = process.env.DATABASE_URL ?? "";
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 5 });
    return {
      async query(sql, params) {
        const res = await pool.query(sql, params as unknown[]);
        return res.rows;
      },
      async exec(sql) {
        await pool.query(sql);
      },
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await fn({
            async query(sql, params) {
              return (await client.query(sql, params as unknown[])).rows;
            },
          });
          await client.query("COMMIT");
          return result;
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      },
    };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  if (url !== "memory://") (await import("node:fs")).mkdirSync(".data", { recursive: true });
  const db = url === "memory://" ? new PGlite() : new PGlite(".data/pglite");
  return {
    async query(sql, params) {
      return (await db.query(sql, params as unknown[])).rows as never[];
    },
    async exec(sql) {
      await db.exec(sql);
    },
    async tx(fn) {
      return db.transaction(async (t) =>
        fn({ query: async (sql, params) => (await t.query(sql, params as unknown[])).rows as never[] }),
      );
    },
  };
}

// One driver per process. Kept on globalThis so Next.js hot reload does not open new pools.
const g = globalThis as unknown as { __twiggyDb?: Promise<Driver> };

function driver(): Promise<Driver> {
  g.__twiggyDb ??= createDriver()
    .then(async (d) => {
      await d.exec(SCHEMA_SQL);
      await seedCatalogue(d);
      return d;
    })
    .catch((err) => {
      g.__twiggyDb = undefined; // let the next request retry instead of failing forever
      throw err;
    });
  return g.__twiggyDb;
}

export async function query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
  return (await driver()).query<T>(sql, params);
}

/** The default connection, for functions that can also run inside a transaction. */
export const db: Queryable = { query };

export async function tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  return (await driver()).tx(fn);
}

/** Loads the 120 restaurants and 3,000 dishes once. Ids are kept exactly as in the dataset. */
async function seedCatalogue(d: Driver) {
  const [{ n }] = await d.query<{ n: number }>("SELECT count(*)::int AS n FROM dishes");
  if (n >= dishesJson.length) return;

  await d.query(
    `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
     SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
     FROM jsonb_to_recordset($1::jsonb) AS r(id text, name text, city text, cuisine text, description text,
       lat double precision, lng double precision, rating double precision, open_hours text, is_open boolean, price_band int)
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(restaurantsJson)],
  );
  await d.query(
    `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
     SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM jsonb_to_recordset($1::jsonb) AS x(id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
       spice_level int, allergens text[], price int, prep_minutes int, rating double precision)
     ON CONFLICT (id) DO NOTHING`,
    [JSON.stringify(dishesJson)],
  );
}
