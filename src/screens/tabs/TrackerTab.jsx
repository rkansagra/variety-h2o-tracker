import { useNavigate } from "react-router-dom";
import { useUser } from "../../userContext";
import { WATER_TYPE_LABELS, accountLabel } from "../../lib/customers";
import { styles } from "../../styles";
import LedgerDayList from "../../components/LedgerDayList";
import { hasEnoughVisits } from "../../lib/recap";
import { recapAvailable, useRecapStats } from "../../lib/useRecapStats";

// Home (`/`): a signed-in customer's balance and recent activity (grouped by day, with a link to
// the full history at /history), or a sign-in prompt for someone
// who tapped Home while signed out. HomeRoute in MainApp sends the admin to Customers.
export default function TrackerTab() {
  const { currentUser, notifications, isLoading, historyUnavailable } = useUser();
  const navigate = useNavigate();
  const isCustomerHome = Boolean(currentUser && currentUser.role !== "admin");
  // A customer can have several accounts linked under one login (one per water type, say): each
  // gets its own balance card, and the recent list labels which account each entry is on.
  const accounts = isCustomerHome ? (currentUser.accounts || [currentUser]) : [];
  const multipleAccounts = accounts.length > 1;
  const accountIds = new Set(accounts.map((account) => account.id));
  const accountsById = Object.fromEntries(accounts.map((account) => [account.id, account]));
  const history = isCustomerHome ? (notifications || []).filter((n) => accountIds.has(n.userId)) : [];
  const firstName = (currentUser?.name || "").trim().split(/\s+/)[0];
  // The quarterly recap banner (ROADMAP item Q): in recap months only, for customers with enough
  // visits to make a card worth sharing. Nothing shows while loading or if it fails.
  const recap = useRecapStats(isCustomerHome && recapAvailable());
  const showRecapBanner = hasEnoughVisits(recap.stats);

  return (
    <div id="vh2o-tracker-home" className={isCustomerHome ? "vh2o-home" : undefined}>
      {isCustomerHome && (
      <div id="vh2o-tracker-profile" className="vh2o-home-profile">
        <div>
          <h1 id="vh2o-tracker-user-name" style={styles.pageTitle}>{firstName ? `Hi, ${firstName}` : "Hi there"}</h1>
          <p style={styles.pageSubtitle}>
            {multipleAccounts
              ? `Customer ${accounts.map((account) => `#${account.id}`).join(", ")}`
              : `Customer #${currentUser.id}`}
            {currentUser.memberSince && (
              <span id="vh2o-tracker-member-since"> · member since {currentUser.memberSince}</span>
            )}
          </p>
        </div>
        {multipleAccounts ? (
        <section id="vh2o-tracker-accounts" aria-label="Balances" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {accounts.map((account) => (
            <div key={account.id} id={`vh2o-tracker-account-card-${account.id}`}
              style={{ ...styles.card, padding: 16, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "var(--vh2o-text-muted)" }}>
                  {WATER_TYPE_LABELS[account.waterType] ? `${WATER_TYPE_LABELS[account.waterType]} Water` : "Prepaid gallons"}
                  {" · "}#{account.id}
                </div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                  <span id={`vh2o-tracker-account-gallons-${account.id}`}
                    style={{ fontSize: 32, lineHeight: "36px", fontWeight: 800, color: "var(--vh2o-text)", fontVariantNumeric: "tabular-nums" }}>
                    {account.gallons.toLocaleString()}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: "var(--vh2o-text-muted)" }}>gallons left</span>
                </div>
              </div>
              <button id={`vh2o-tracker-account-history-btn-${account.id}`} type="button"
                onClick={() => navigate(`/history?account=${account.id}`)}
                aria-label={`Activity for ${accountLabel(account)}`}
                style={{ ...styles.linkBtn, minHeight: 44, whiteSpace: "nowrap" }}>
                Activity
              </button>
            </div>
          ))}
        </section>
        ) : (
        <section id="vh2o-tracker-points-pill" aria-label="Balance" style={{ ...styles.card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--vh2o-text-muted)" }}>Prepaid gallons left</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
            <span style={{ fontSize: 52, lineHeight: "52px", fontWeight: 800, letterSpacing: "-1px", color: "var(--vh2o-text)", fontVariantNumeric: "tabular-nums" }}>
              {currentUser.gallons.toLocaleString()}
            </span>
            <span style={{ fontSize: 16, fontWeight: 700, color: "var(--vh2o-text-muted)" }}>gallons</span>
          </div>
          {currentUser.waterType && (
            <div>
              <span id="vh2o-tracker-water-type" style={styles.accentPill}>
                {WATER_TYPE_LABELS[currentUser.waterType] || currentUser.waterType} Water
              </span>
            </div>
          )}
        </section>
        )}
      </div>
      )}
      <div
        id="vh2o-tracker-section"
        className={isCustomerHome ? "vh2o-home-section" : undefined}
        style={isCustomerHome ? undefined : styles.rewardsList}
      >
        {isLoading ? (
          <p style={{ color: "var(--vh2o-text-subtle)", marginTop: 20 }}>Loading…</p>
        ) : !currentUser ? (
          <div id="vh2o-tracker-signed-out" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 8, maxWidth: 440 }}>
            <h1 style={styles.pageTitle}>Your gallons</h1>
            <p style={{ ...styles.pageSubtitle, fontSize: 15, lineHeight: "22px" }}>
              Sign in to see your prepaid balance and recent fills. Use the email we have on file
              for you; we&apos;ll send you a code.
            </p>
            <button id="vh2o-tracker-login-btn" type="button" onClick={() => navigate("/login")} style={styles.loginBtn}>
              Sign in
            </button>
            <button id="vh2o-tracker-browse-menu-btn" type="button" onClick={() => navigate("/menu")} style={styles.secondaryBtn}>
              Browse the menu
            </button>
          </div>
        ) : isCustomerHome ? (
          <>
            {showRecapBanner && (
              <section id="vh2o-tracker-recap-banner" aria-label="Your recap"
                style={{ ...styles.card, padding: 16, display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: "var(--vh2o-text)" }}>{recap.period.title}</div>
                <p style={{ margin: 0, fontSize: 14, lineHeight: "20px", color: "var(--vh2o-text-muted)" }}>
                  {recap.stats.gallonsFilled.toLocaleString()} gallons and {recap.stats.visits.toLocaleString()} visits.
                  See your recap card and share it if you like.
                </p>
                <button id="vh2o-tracker-recap-open-btn" type="button" onClick={() => navigate("/recap")}
                  style={{ ...styles.secondaryBtn, alignSelf: "flex-start" }}>
                  See your recap
                </button>
              </section>
            )}
            <h2 id="vh2o-tracker-history-title" style={styles.sectionTitle}>Recent activity</h2>
            <div id="vh2o-tracker-history" className="vh2o-home-history">
            {history.length > 0 ? (
              <>
                <LedgerDayList entries={history} idPrefix="vh2o-tracker-notification"
                  accountLabelFor={multipleAccounts ? (entry) => accountLabel(accountsById[entry.userId]) : undefined} />
                <button id="vh2o-tracker-history-see-all" type="button" onClick={() => navigate("/history")}
                  style={{ ...styles.linkBtn, alignSelf: "flex-start", minHeight: 44 }}>
                  See all activity
                </button>
              </>
            ) : historyUnavailable ? (
              <p id="vh2o-tracker-history-unavailable" style={{ color: "var(--vh2o-text-subtle)" }}>
                Your recent history couldn&apos;t be loaded right now. Your balance above is current.
              </p>
            ) : (
              <p id="vh2o-tracker-history-empty" style={{ color: "var(--vh2o-text-subtle)" }}>
                No activity on your account yet
              </p>
            )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
