// A throwaway in-memory Postgres (PGlite) with the real schema.sql and the synthetic store in
// seed.sql, plus a callRpc that calls the assistant_* functions the way the Edge Function does:
// as the signed-in admin, in a read-only transaction.
import { readFileSync } from "node:fs";
import { PGlite, types } from "@electric-sql/pglite";

const SUPABASE_DIR = new URL("..", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, SUPABASE_DIR), "utf8");

// The seeded admin's auth user id (seed.sql).
export const ADMIN_AUTH_ID = "00000000-0000-4000-b000-000000000001";

export interface EvalDb {
  db: PGlite;
  callRpc: (rpc: string, args: Record<string, unknown>) => Promise<unknown[]>;
  // Changes if anything writes to the ledger or balances.
  fingerprint: () => Promise<string>;
  close: () => Promise<void>;
}

export async function createEvalDb(): Promise<EvalDb> {
  const db = new PGlite({
    // Shape rows like PostgREST's JSON: dates and timestamps as strings, bigints as numbers.
    parsers: {
      [types.INT8]: (value: string) => Number(value),
      [types.DATE]: (value: string) => value,
      [types.TIMESTAMP]: (value: string) => value,
      [types.TIMESTAMPTZ]: (value: string) => value,
    },
  });
  await db.exec(read("tests/supabase_stub.sql"));
  await db.exec(read("schema.sql"));
  await db.exec(read("evals/seed.sql"));

  const claims = JSON.stringify({ sub: ADMIN_AUTH_ID, role: "authenticated" });

  async function callRpc(rpc: string, args: Record<string, unknown>) {
    if (!/^assistant_[a-z_]+$/.test(rpc)) throw new Error(`Not an assistant function: ${rpc}`);
    const names = Object.keys(args);
    for (const name of names) {
      if (!/^p_[a-z_]+$/.test(name)) throw new Error(`Bad argument name: ${name}`);
    }
    const call = `select * from public.${rpc}(${names.map((name, i) => `${name} => $${i + 1}`).join(", ")})`;
    try {
      return await db.transaction(async (tx) => {
        await tx.exec("set transaction read only; set local role authenticated;");
        await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
        const result = await tx.query(call, names.map((name) => args[name]));
        return result.rows;
      });
    } catch (error) {
      // The message only, like PostgREST's error.message.
      throw new Error(error instanceof Error ? error.message : String(error));
    }
  }

  async function fingerprint() {
    const result = await db.query<{ fingerprint: string }>(
      `select concat_ws('/', (select sum(gallons) from public.profiles), (select count(*) from public.gallon_transactions),
         (select max(updated_at) from public.profiles)) as fingerprint`,
    );
    return result.rows[0].fingerprint;
  }

  return { db, callRpc, fingerprint, close: () => db.close() };
}
