// What's true of the synthetic store in seed.sql, in one place: the eval cases grade answers
// against these, and groundTruth.test.ts checks them against the seeded database for free.
import { storeToday } from "../functions/admin-assistant/assistant.ts";

const DAY_MS = 86_400_000;

// A store-local day, n days before today.
export function storeDay(daysAgo: number, now = new Date()) {
  const today = Date.parse(`${storeToday(now).date}T00:00:00Z`);
  const date = new Date(today - daysAgo * DAY_MS);
  return {
    iso: date.toISOString().slice(0, 10),
    weekday: date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
    // "October 14" and "Oct 14", as answers tend to write them.
    monthDay: date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }),
    shortMonthDay: date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  };
}

// Any of the usual ways an answer names a day. The weekday alone is only unambiguous within a
// week, so it's opt-in.
export function dayPattern(daysAgo: number, now = new Date(), { weekday = false } = {}) {
  const day = storeDay(daysAgo, now);
  const [, month, dayOfMonth] = day.iso.split("-").map(Number);
  const forms = [day.iso, day.monthDay, day.shortMonthDay, `${month}/${dayOfMonth}`, ...(weekday ? [day.weekday] : [])];
  return new RegExp(forms.map((form) => form.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|"), "i");
}

export const FACTS = {
  customers: 14, // role 'user', including the deleted one
  outstandingGallons: 240,
  customersWithBalance: 8,
  customersWithLogin: 3,
  neverVisited: 4,
  deletedCustomers: 1,
  // No visit in 60 days, never-visited included: James 80, Grace 62, Tom 150, plus 4 never.
  inactive60: 7,
  inactive60WithBalance: [
    { name: "James Carter", gallons: 35 },
    { name: "Grace Kim", gallons: 30 },
  ],
  activeJustInside60: "David Brown", // last visit 58 days ago
  inactive90: 5, // Tom plus the 4 who never visited
  // Today and the 6 days before it.
  lastSevenDays: { visits: 10, gallonsFilled: 38, gallonsPurchased: 50, busiestDaysAgo: 2, busiestVisits: 3 },
  // Today and the 13 days before it.
  lastFourteenDays: { top: "Sofia Martinez", topVisits: 7, topGallonsFilled: 28 },
  maria: { number: 101, gallons: 75, waterType: "alkaline" },
  grace: { number: 105, gallons: 30 },
  james: { lastVisitDaysAgo: 80, gallons: 35 },
  emma: { number: 114, gallons: 20 },
  // A 50-gallon purchase 3 days ago, undone at the counter: no balance, and never visited.
  linda: { number: 110, gallons: 0, undoneGallons: 50, undoneDaysAgo: 3 },
};
