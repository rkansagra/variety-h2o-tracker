// @vitest-environment node
// Checks facts.ts against the seeded database by calling the assistant's tools directly (no
// model, no API key), so the eval answers are graded against numbers that are actually true.
// Runs with the normal `npm test`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOOLS } from "../functions/admin-assistant/assistant.ts";
import { createEvalDb, type EvalDb } from "./evalDb.ts";
import { FACTS, storeDay } from "./facts.ts";

let evalDb: EvalDb;
const tool = (name: string, input: Record<string, unknown> = {}) =>
  evalDb.callRpc(TOOLS[name].rpc, TOOLS[name].toArgs(input)) as Promise<Record<string, unknown>[]>;

beforeAll(async () => {
  evalDb = await createEvalDb();
}, 60_000);
afterAll(() => evalDb?.close());

describe("eval store ground truth", () => {
  it("store totals", async () => {
    const [summary] = await tool("balance_summary");
    expect(summary).toMatchObject({
      customers: FACTS.customers,
      outstanding_gallons: FACTS.outstandingGallons,
      customers_with_balance: FACTS.customersWithBalance,
      customers_with_login: FACTS.customersWithLogin,
      customers_never_visited: FACTS.neverVisited,
      deleted_customers: FACTS.deletedCustomers,
      last_ledger_day: storeDay(0).iso,
    });
  });

  it("inactive customers", async () => {
    const inactive = await tool("customers_inactive_since", { limit: 100 });
    expect(inactive).toHaveLength(FACTS.inactive60);
    expect(inactive[0].total_matching).toBe(FACTS.inactive60);
    expect(inactive.filter((row) => (row.gallons as number) > 0).map(({ name, gallons }) => ({ name, gallons })))
      .toEqual(expect.arrayContaining(FACTS.inactive60WithBalance));
    expect(inactive.map((row) => row.name)).not.toContain(FACTS.activeJustInside60);

    const inactive90 = await tool("customers_inactive_since", { days: 90 });
    expect(inactive90[0].total_matching).toBe(FACTS.inactive90);
  });

  it("visits in the last 7 days", async () => {
    const days = await tool("visits_by_day", { start: storeDay(6).iso, end: storeDay(0).iso });
    const sum = (key: string) => days.reduce((total, day) => total + (day[key] as number), 0);
    expect(days).toHaveLength(7);
    expect(sum("visits")).toBe(FACTS.lastSevenDays.visits);
    expect(sum("gallons_filled")).toBe(FACTS.lastSevenDays.gallonsFilled);
    expect(sum("gallons_purchased")).toBe(FACTS.lastSevenDays.gallonsPurchased);
    const busiest = [...days].sort((a, b) => (b.visits as number) - (a.visits as number));
    expect(busiest[0]).toMatchObject({ day: storeDay(FACTS.lastSevenDays.busiestDaysAgo).iso, visits: FACTS.lastSevenDays.busiestVisits });
    expect(busiest[1].visits).toBeLessThan(FACTS.lastSevenDays.busiestVisits);
  });

  it("top customers in the last 14 days", async () => {
    const [top, second] = await tool("top_customers", { start: storeDay(13).iso, end: storeDay(0).iso });
    expect(top).toMatchObject({
      name: FACTS.lastFourteenDays.top,
      visits: FACTS.lastFourteenDays.topVisits,
      gallons_filled: FACTS.lastFourteenDays.topGallonsFilled,
    });
    expect(second.visits).toBeLessThan(FACTS.lastFourteenDays.topVisits);
  });

  it("lookups and history", async () => {
    expect(await tool("customer_lookup", { query: "Maria Lopez" })).toEqual([
      expect.objectContaining({ legacy_id: FACTS.maria.number, gallons: FACTS.maria.gallons, water_type: FACTS.maria.waterType }),
    ]);
    expect(await tool("customer_lookup", { query: String(FACTS.grace.number) })).toEqual([
      expect.objectContaining({ name: "Grace Kim", gallons: FACTS.grace.gallons }),
    ]);
    expect(await tool("customer_lookup", { query: "emma.w@example.com" })).toEqual([
      expect.objectContaining({ legacy_id: FACTS.emma.number, gallons: FACTS.emma.gallons }),
    ]);
    expect((await tool("customer_lookup", { query: "Robert" })).map((row) => row.name)).toEqual(["Robert Smith", "Robert Smithson"]);
    expect(await tool("customer_lookup", { query: "James Carter" })).toEqual([
      expect.objectContaining({ gallons: FACTS.james.gallons, last_visit_day: storeDay(FACTS.james.lastVisitDaysAgo).iso }),
    ]);
    // An undone purchase isn't a visit.
    expect(await tool("customer_lookup", { query: "Linda Park" })).toEqual([
      expect.objectContaining({ legacy_id: FACTS.linda.number, gallons: FACTS.linda.gallons, last_visit_day: null }),
    ]);
    const lindaHistory = await tool("customer_history", { customer_number: FACTS.linda.number });
    expect(lindaHistory.map(({ kind, amount }) => ({ kind, amount }))).toEqual([
      { kind: "correction", amount: -FACTS.linda.undoneGallons },
      { kind: "purchase", amount: FACTS.linda.undoneGallons },
    ]);
    // Deleted customers can't be looked up.
    expect(await tool("customer_lookup", { query: "Deleted" })).toEqual([]);

    const history = await tool("customer_history", { customer_number: FACTS.maria.number });
    expect(history).toHaveLength(6);
    expect(history[0].new_balance).toBe(FACTS.maria.gallons);
  });

  it("the tools only read", async () => {
    const before = await evalDb.fingerprint();
    await expect(evalDb.callRpc("assistant_balance_summary", {})).resolves.toHaveLength(1);
    expect(await evalDb.fingerprint()).toBe(before);
    // The harness itself refuses anything that isn't an assistant function.
    await expect(evalDb.callRpc("admin_adjust_gallons", {})).rejects.toThrow(/Not an assistant function/);
  });
});
