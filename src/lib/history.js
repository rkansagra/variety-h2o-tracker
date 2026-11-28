// Ledger history grouped by store-local day (ROADMAP item H). Days are Tucson days
// (America/Phoenix, no daylight saving), the same day the assistant counts a visit on, so an
// evening fill never lands on "tomorrow" for a viewer in another time zone.
export const STORE_TIME_ZONE = "America/Phoenix";

const dayKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: STORE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: STORE_TIME_ZONE, hour: "numeric", minute: "2-digit",
});
const dayLabelFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", weekday: "short", month: "short", day: "numeric",
});
const dayLabelWithYearFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric",
});

// "2026-11-26" for the store-local day a timestamp falls on.
export function storeDayKey(timestamp) {
  return dayKeyFormat.format(new Date(timestamp));
}

// "2:15 PM", store-local.
export function storeTime(timestamp) {
  return timeFormat.format(new Date(timestamp));
}

// "Today", "Yesterday", "Mon, Nov 24", or "Mon, Nov 24, 2025" for another year.
export function dayLabel(dayKey, now = new Date()) {
  const today = storeDayKey(now);
  const yesterday = storeDayKey(new Date(new Date(now).getTime() - 24 * 60 * 60 * 1000));
  if (dayKey === today) return "Today";
  if (dayKey === yesterday) return "Yesterday";
  // The key is a calendar date, so format it as UTC midnight to keep the same day everywhere.
  const date = new Date(`${dayKey}T00:00:00Z`);
  return (dayKey.slice(0, 4) === today.slice(0, 4) ? dayLabelFormat : dayLabelWithYearFormat).format(date);
}

// Newest-first entries (each with a `timestamp`) -> [{ key, label, entries }], newest day first,
// keeping the entries' order within each day.
export function groupByDay(entries, now = new Date()) {
  const groups = [];
  for (const entry of entries) {
    const key = storeDayKey(entry.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.entries.push(entry);
    } else {
      groups.push({ key, label: dayLabel(key, now), entries: [entry] });
    }
  }
  return groups;
}
