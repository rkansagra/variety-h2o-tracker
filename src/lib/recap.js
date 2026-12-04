import { storeDayKey } from "./history";
import { formatMemberSince } from "./format";

// The quarterly recap card (ROADMAP item Q): a customer's water visits for the last three months,
// drawn as a shareable image. Pure helpers only; the numbers come from my_season_stats() through
// UserProvider's fetchMyRecapStats(), and the card is drawn by components/RecapCard.jsx.

// Below this many visits in the quarter the card isn't offered: "1 gallon filled" flatters neither
// the customer nor the shop.
export const MIN_RECAP_VISITS = 3;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
const toDay = (now) => (typeof now === "string" ? now : storeDayKey(now));

// The recap comes out quarterly: the banner, the /history link, and /recap itself exist only in
// the first month of each quarter (January, April, July, October), store time, and cover the
// quarter just ended. The owners tie it to an in-store deal (share it to your story, get free
// gallons), advertised at the counter, not in the app.
export function isRecapMonth(now = new Date()) {
  return (Number(toDay(now).slice(5, 7)) - 1) % 3 === 0;
}

// The last full quarter before a store-local day ("YYYY-MM-DD", or a Date): in January, October
// through December of the year before; in April, January through March; and so on.
export function recapPeriod(now = new Date()) {
  const day = toDay(now);
  let year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  // The first month of this quarter, then three months back.
  let first = month - ((month - 1) % 3) - 3;
  if (first < 1) {
    first += 12;
    year -= 1;
  }
  const last = first + 2;
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  const label = `${MONTHS[first - 1]}–${MONTHS[last - 1]} ${year}`;
  return {
    year,
    label,
    title: `Your ${label} at Variety H2O`,
    start: `${year}-${pad(first)}-01`,
    end: `${year}-${pad(last)}-${pad(lastDay)}`,
  };
}

export function hasEnoughVisits(stats) {
  return Boolean(stats && stats.visits >= MIN_RECAP_VISITS);
}

const shortDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const shortDateWithYear = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

// "Oct 3 – Dec 2, 2026" from two "YYYY-MM-DD" days, or "" when there are none.
export function visitRange(first, last) {
  if (!first || !last) return "";
  const a = new Date(`${first}T00:00:00Z`);
  const b = new Date(`${last}T00:00:00Z`);
  if (first === last) return shortDateWithYear.format(b);
  const left = first.slice(0, 4) === last.slice(0, 4) ? shortDate.format(a) : shortDateWithYear.format(a);
  return `${left} – ${shortDateWithYear.format(b)}`;
}

// Everything written on the card, from the year and the stats. Kept here (not in the drawing
// code) so tests can check exactly what a shared image says. Nothing that identifies the
// customer: no name, email, customer number, or balance.
export function recapCardText(stats, period) {
  const n = (value) => Number(value || 0).toLocaleString("en-US");
  const rows = [
    { value: n(stats.visits), label: stats.visits === 1 ? "visit" : "visits" },
    { value: n(stats.bottlesAvoided), label: "plastic bottles skipped" },
  ];
  if (stats.favoriteWeekday) rows.push({ value: `${stats.favoriteWeekday}s`, label: "favorite refill day" });
  const since = formatMemberSince(stats.customerSince);
  if (since) rows.push({ value: since, label: "customer since" });
  return {
    title: period.title,
    range: visitRange(stats.firstVisit, stats.lastVisit),
    headline: { value: n(stats.gallonsFilled), label: stats.gallonsFilled === 1 ? "gallon filled" : "gallons filled" },
    rows,
    footnote: "Bottles counted as standard 16.9 oz, about 7.5 to a gallon.",
    shopName: "Variety H2O + Ice Cream",
    website: "varietyh2o.com",
  };
}

// The card as one sentence, for the preview's accessible name and the share sheet's text.
export function recapSummary(text) {
  const parts = [text.title, text.range, `${text.headline.value} ${text.headline.label}`, ...text.rows.map((r) => `${r.value} ${r.label}`)];
  return parts.filter(Boolean).join(". ") + ".";
}
