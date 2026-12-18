import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { useUser } from "../userContext";
import { ICON_SIZE } from "../lib/ui";
import { styles } from "../styles";
import LedgerDayList from "../components/LedgerDayList";
import { accountLabel } from "../lib/customers";
import { hasEnoughVisits } from "../lib/recap";
import { recapAvailable, useRecapStats } from "../lib/useRecapStats";

// `/history`: a signed-in customer's whole ledger, grouped by day with staff notes (ROADMAP item
// H), loaded a page at a time. Home links here from its recent list. The admin reads a
// customer's history from the customer card instead, so the admin is sent to /admin.
// A customer with linked accounts sees them all together, each entry labeled with its account, or
// one account at a time (`?account=<customer number>`, what Home's per-account Activity opens).
export default function HistoryScreen() {
  const { currentUser, isLoading, fetchMyHistory } = useUser();
  const navigate = useNavigate();
  const [entries, setEntries] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const isCustomer = Boolean(currentUser && currentUser.role !== "admin");
  const accounts = isCustomer ? (currentUser.accounts || [currentUser]) : [];
  const multipleAccounts = accounts.length > 1;
  const accountsById = Object.fromEntries(accounts.map((account) => [account.id, account]));
  const requestedAccount = Number(searchParams.get("account"));
  // Only one of their own accounts narrows the list; anything else shows them all.
  const selectedAccount = multipleAccounts ? accountsById[requestedAccount] || null : null;
  const selectedAccountId = selectedAccount?.id ?? null;
  // A second way to the quarterly recap (ROADMAP item Q), in recap months, once there's enough
  // to show.
  const recap = useRecapStats(isCustomer && recapAvailable());

  useEffect(() => {
    if (!isCustomer) return undefined;
    let cancelled = false;
    fetchMyHistory({ accountId: selectedAccountId }).then((result) => {
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) {
        setError(result.message || "Couldn't load your history");
        return;
      }
      setEntries(result.entries);
      setHasMore(result.hasMore);
    });
    return () => {
      cancelled = true;
    };
    // Loaded once per visit; a new entry while here shows on Home and on the next visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomer, selectedAccountId]);

  const loadMore = async () => {
    setLoading(true);
    setError("");
    const result = await fetchMyHistory({ before: entries[entries.length - 1]?.id, accountId: selectedAccountId });
    setLoading(false);
    if (!result.ok) {
      setError(result.message || "Couldn't load more history");
      return;
    }
    setEntries((previous) => [...previous, ...result.entries]);
    setHasMore(result.hasMore);
  };

  if (isLoading) return null;
  if (currentUser?.role === "admin") return <Navigate to="/admin" replace />;
  if (!currentUser) return <Navigate to="/" replace />;

  return (
    <div id="vh2o-history" style={{ display: "flex", flexDirection: "column", gap: 12, padding: "20px 16px 0", maxWidth: 720 }}>
      <button id="vh2o-history-back-btn" type="button" onClick={() => navigate("/")}
        style={{ ...styles.linkBtn, display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 44 }}>
        <ChevronLeft size={ICON_SIZE.inline + 2} aria-hidden="true" /> Home
      </button>
      <h1 id="vh2o-history-title" style={styles.pageTitle}>Your activity</h1>
      <p style={styles.pageSubtitle}>
        {selectedAccount
          ? <>Every fill and purchase on {accountLabel(selectedAccount)}, with any note from staff. {selectedAccount.gallons.toLocaleString()} gallons left.</>
          : multipleAccounts
            ? <>Every fill and purchase on your accounts, with any note from staff.</>
            : <>Every fill and purchase on your account, with any note from staff. {currentUser.gallons.toLocaleString()} gallons left.</>}
      </p>
      {multipleAccounts && (
        <div id="vh2o-history-accounts" role="group" aria-label="Which account" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {[null, ...accounts].map((account) => {
            const pressed = (account?.id ?? null) === selectedAccountId;
            return (
              <button key={account?.id ?? "all"} id={`vh2o-history-account-${account?.id ?? "all"}`} type="button"
                aria-pressed={pressed}
                onClick={() => {
                  if (pressed) return;
                  setLoading(true);
                  setError("");
                  setEntries([]);
                  setHasMore(false);
                  setSearchParams(account ? { account: String(account.id) } : {}, { replace: true });
                }}
                style={{ ...styles.subtleBtn, ...(pressed ? { border: "1px solid var(--vh2o-accent)", color: "var(--vh2o-accent-soft)" } : {}) }}>
                {account ? accountLabel(account) : "All accounts"}
              </button>
            );
          })}
        </div>
      )}
      {hasEnoughVisits(recap.stats) && (
        <button id="vh2o-history-recap-link" type="button" onClick={() => navigate("/recap")}
          style={{ ...styles.linkBtn, alignSelf: "flex-start", minHeight: 44 }}>
          {recap.period.title}: see your recap card
        </button>
      )}
      {entries.length > 0 && (
        <LedgerDayList entries={entries} idPrefix="vh2o-history-entry" headingLevel={2}
          accountLabelFor={multipleAccounts && !selectedAccount ? (entry) => accountLabel(accountsById[entry.userId]) : undefined} />
      )}
      {!loading && !error && entries.length === 0 && (
        <p id="vh2o-history-empty" style={{ color: "var(--vh2o-text-subtle)" }}>No activity on your account yet</p>
      )}
      {loading && <p id="vh2o-history-loading" style={{ color: "var(--vh2o-text-subtle)" }}>Loading…</p>}
      {error && <p id="vh2o-history-error" role="alert" style={{ color: "var(--vh2o-danger)" }}>{error}</p>}
      {hasMore && !loading && (
        <button id="vh2o-history-load-more-btn" type="button" onClick={loadMore} style={{ ...styles.secondaryBtn, marginBottom: 16 }}>
          Show older activity
        </button>
      )}
    </div>
  );
}
