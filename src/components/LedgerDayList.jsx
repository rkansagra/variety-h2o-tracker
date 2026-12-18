import { Minus, Plus } from "lucide-react";
import { ICON_SIZE } from "../lib/ui";
import { ledgerLabel } from "../lib/customers";
import { groupByDay, storeTime } from "../lib/history";
import { styles } from "../styles";

// "Filled", "10 gallons"; a correction gets a sign ("+50 gallons") since it can go either way.
function entryTitle(entry) {
  const size = Math.abs(entry.amount);
  const sign = entry.kind === "correction" ? (entry.amount > 0 ? "+" : "−") : "";
  return { label: ledgerLabel(entry.kind, entry.amount), amount: `${sign}${size} gallon${size === 1 ? "" : "s"}` };
}

// A customer's ledger entries grouped by store-local day (ROADMAP item H): a day heading, then
// that day's entries with their time, the staff note, and the balance after. Used by Home's
// recent list and the full /history page; `idPrefix` keeps each one's DOM IDs stable
// (TEST_IDS.md). `headingLevel` keeps the outline unbroken: 3 under Home's "Recent activity" (an
// h2), 2 directly under /history's page title (an h1). `accountLabelFor` (for a customer with
// linked accounts) names the account each entry is on, after its time.
export default function LedgerDayList({ entries, idPrefix, headingLevel = 3, accountLabelFor }) {
  const DayHeading = `h${headingLevel}`;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {groupByDay(entries).map((day) => (
        <section key={day.key} id={`${idPrefix}-day-${day.key}`} aria-label={day.label}>
          <DayHeading style={{ margin: "0 0 8px", fontSize: 13, fontWeight: 800, color: "var(--vh2o-text-muted)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            {day.label}
          </DayHeading>
          <div style={styles.listCard}>
            {day.entries.map((entry, i) => {
              const { label, amount } = entryTitle(entry);
              const credit = entry.amount > 0;
              return (
                <div id={`${idPrefix}-card-${entry.id}`} key={entry.id}
                  style={{ ...styles.listRow, ...(i > 0 ? styles.listDivider : {}) }}>
                  <div id={`${idPrefix}-icon-${entry.id}`} aria-hidden="true" style={{
                    ...styles.notificationIcon,
                    background: credit ? "var(--vh2o-success-tint)" : "var(--vh2o-danger-tint)",
                    color: credit ? "var(--vh2o-success)" : "var(--vh2o-danger)",
                  }}>
                    {credit ? <Plus size={ICON_SIZE.inline + 2} /> : <Minus size={ICON_SIZE.inline + 2} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={styles.notificationTitle}>
                      {label} <span id={`${idPrefix}-amount-${entry.id}`}>{amount}</span>
                    </div>
                    <div id={`${idPrefix}-time-${entry.id}`} style={styles.notificationTime}>
                      {storeTime(entry.timestamp)}
                      {accountLabelFor && (
                        <span id={`${idPrefix}-account-${entry.id}`}> · {accountLabelFor(entry)}</span>
                      )}
                    </div>
                    {entry.note && (
                      <div id={`${idPrefix}-note-${entry.id}`} style={{ ...styles.notificationDetails, fontStyle: "italic", overflowWrap: "anywhere" }}>
                        {entry.note}
                      </div>
                    )}
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--vh2o-text-muted)", whiteSpace: "nowrap" }}>
                    {entry.newBalance} left
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
