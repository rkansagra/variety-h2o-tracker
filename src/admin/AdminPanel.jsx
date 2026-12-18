import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, Minus, Plus } from "lucide-react";
import { useUser } from "../userContext";
import { ICON_SIZE, buttonProps, useDialog } from "../lib/ui";
import { WATER_TYPE_LABELS, isActiveCustomer, ledgerLabel } from "../lib/customers";
import { styles } from "../styles";
import { UNDO_NOTE } from "../lib/counter";
import AdminUserRow from "./AdminUserRow";

// The admin's Customers page, counter first (ROADMAP item F): a search box on top, the matching
// customers beside one customer's card (Filled/Bought with Undo; see AdminUserRow), Add customer,
// and the full-history sheet. "Ask the ledger" has its own tab (/admin/assistant). The list state
// (search, filter, sort) comes from MainApp in `view` so it survives switching tabs; the selected
// customer comes from the URL
// (`/admin/customers/:customerId`). The database does the searching (searchCustomers()), so only the
// customers a search matched ever reach this screen.
export default function AdminPanel({ view, sizeClass }) {
  const {
    adjustGallons, fetchUserHistory, correctTransaction, updateWaterType, setCustomerEmail, anonymizeCustomer, addCustomer,
    linkCustomerAccount, unlinkCustomerAccount, setCustomerName, reviewNameRequest,
    searchCustomers, getCustomer, fetchCustomerSummary, fetchNameRequests,
  } = useUser();
  const {
    searchQuery, setSearchQuery, adminFilter, setAdminFilter, adminSort, setAdminSort,
    selectedCustomerId,
  } = view;
  const navigate = useNavigate();
  const [historyUser, setHistoryUser] = useState(null);
  const [historyTransactions, setHistoryTransactions] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  // "Correct a mistake" in the history sheet: the entry being corrected, and its required note.
  const [correctingId, setCorrectingId] = useState(null);
  const [correctionNote, setCorrectionNote] = useState("");
  const [correctionError, setCorrectionError] = useState("");
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [addCustomerError, setAddCustomerError] = useState("");
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  // After Add customer: whether the welcome email went out, shown above that customer's card.
  // { customerId, text, sent }
  const [addedNotice, setAddedNotice] = useState(null);
  // Search results, tagged with the search they answer, so a slow response never shows under a
  // newer query.
  const [results, setResults] = useState({ key: "", customers: [], totalMatches: 0, error: "" });
  const [summary, setSummary] = useState(null); // { total, active }
  // Customers waiting on a name fix they asked for (approved or rejected here).
  const [nameRequests, setNameRequests] = useState([]);
  const [nameReviewError, setNameReviewError] = useState("");
  const [reviewingId, setReviewingId] = useState(null);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  // Bumped after every successful edit, so the list, summary, and details panel re-fetch.
  const [dataVersion, setDataVersion] = useState(0);
  const refreshData = () => setDataVersion((v) => v + 1);

  // Nothing is listed until 3+ characters are typed, so customer names and balances aren't on
  // show at a glance to anyone who can see the admin screen. The database enforces it too.
  const trimmedQuery = searchQuery.trim();
  const canSearch = trimmedQuery.length >= 3;
  const searchKey = `${trimmedQuery}|${adminFilter}|${adminSort}|${dataVersion}`;

  useEffect(() => {
    if (!canSearch) {
      return undefined;
    }
    let cancelled = false;
    // A short pause after typing, so each keystroke isn't its own request.
    const timer = setTimeout(async () => {
      const result = await searchCustomers({ query: trimmedQuery, filter: adminFilter, sort: adminSort });
      if (cancelled) return;
      setResults(result.ok
        ? { key: searchKey, customers: result.customers, totalMatches: result.totalMatches, error: "" }
        : { key: searchKey, customers: [], totalMatches: 0, error: result.message || "Search failed" });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canSearch, trimmedQuery, adminFilter, adminSort, searchKey, searchCustomers]);

  useEffect(() => {
    let cancelled = false;
    fetchCustomerSummary().then((result) => {
      if (!cancelled && result.ok) setSummary({ total: result.total, active: result.active });
    });
    return () => {
      cancelled = true;
    };
  }, [dataVersion, fetchCustomerSummary]);

  useEffect(() => {
    let cancelled = false;
    fetchNameRequests().then((result) => {
      if (!cancelled && result.ok) setNameRequests(result.requests);
    });
    return () => {
      cancelled = true;
    };
  }, [dataVersion, fetchNameRequests]);

  useEffect(() => {
    if (selectedCustomerId == null) {
      return undefined;
    }
    let cancelled = false;
    getCustomer(selectedCustomerId).then((result) => {
      if (!cancelled && result.ok) setSelectedCustomer(result.customer);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCustomerId, dataVersion, getCustomer]);
  const historySheetRef = useDialog(Boolean(historyUser), () => setHistoryUser(null));

  // Runs an edit, then re-fetches what's on screen if it worked. Returns the edit's result.
  const thenRefresh = async (edit) => {
    const result = await edit;
    if (result.ok) refreshData();
    return result;
  };
  // Filled/Bought save at once; Undo reverses the entry with a correction (ROADMAP item F).
  const handleAdjust = (user, delta, note) => thenRefresh(adjustGallons(user.profileId, delta, note));
  const handleUndo = (transactionId) => thenRefresh(correctTransaction(transactionId, UNDO_NOTE));
  const handleUpdateWaterType = (user, waterType) => thenRefresh(updateWaterType(user.profileId, waterType));
  const handleSetEmail = (user, email) => thenRefresh(setCustomerEmail(user.profileId, email));
  const handleSetName = (user, name) => thenRefresh(setCustomerName(user.profileId, name));
  const handleReviewName = (profileId, approve) => thenRefresh(reviewNameRequest(profileId, approve));
  const reviewFromList = async (request, approve) => {
    setNameReviewError("");
    setReviewingId(request.profileId);
    const result = await handleReviewName(request.profileId, approve);
    setReviewingId(null);
    if (!result.ok) setNameReviewError(result.message || "Unable to update that request");
  };
  // Linked accounts: one customer's several numbers under one login.
  const handleLinkAccount = (user, customerId) => thenRefresh(linkCustomerAccount(user.profileId, customerId));
  const handleUnlinkAccount = (customerId) => thenRefresh(unlinkCustomerAccount(customerId));

  const cancelAddCustomer = () => {
    setIsAddingCustomer(false);
    setNewCustomerName("");
    setNewCustomerEmail("");
    setAddCustomerError("");
  };

  // Saves the new record, then opens it: searching its customer number lists and selects it.
  const handleAddCustomer = async (e) => {
    e.preventDefault();
    setAddCustomerError("");
    setIsSavingCustomer(true);
    const name = newCustomerName.trim();
    const email = newCustomerEmail.trim();
    const result = await addCustomer(name, email);
    setIsSavingCustomer(false);
    if (!result.ok) {
      setAddCustomerError(result.message || "Unable to add the customer");
      return;
    }
    setAddedNotice({
      customerId: result.customerId,
      sent: result.welcomeEmailSent,
      text: result.welcomeEmailSent
        ? `Added ${name}. We emailed ${email} how to sign in.`
        : `Added ${name}, but the welcome email didn't go out. Tell them to sign in at varietyh2o.com with ${email}.`,
    });
    cancelAddCustomer();
    refreshData();
    setSearchQuery(String(result.customerId));
    setAdminFilter("all");
    navigate(`/admin/customers/${result.customerId}`);
  };
  const handleAnonymizeCustomer = (user) => thenRefresh(anonymizeCustomer(user.profileId));

  const loadHistory = async (user) => {
    setHistoryLoading(true);
    const result = await fetchUserHistory(user.profileId);
    setHistoryLoading(false);
    if (!result.ok) {
      setHistoryError(result.message || "Unable to load history");
      return;
    }
    setHistoryTransactions(result.transactions);
  };

  const openHistory = async (user) => {
    setHistoryUser(user);
    setHistoryTransactions([]);
    setHistoryError("");
    setCorrectingId(null);
    await loadHistory(user);
  };

  const startCorrection = (tx) => {
    setCorrectingId(tx.id);
    setCorrectionNote("");
    setCorrectionError("");
  };

  const submitCorrection = async (e) => {
    e.preventDefault();
    setCorrectionError("");
    setIsCorrecting(true);
    const result = await correctTransaction(correctingId, correctionNote.trim());
    setIsCorrecting(false);
    if (!result.ok) {
      setCorrectionError(result.message || "Unable to correct this entry");
      return;
    }
    setCorrectingId(null);
    refreshData();
    await loadHistory(historyUser);
  };

  return (
    <>
      <div id="vh2o-admin-manage-users" className="vh2o-admin" style={{ marginTop: 20 }}>
        <h1 id="vh2o-admin-manage-users-title" style={styles.sectionTitle}>Admin: Customers</h1>
        {(() => {
          const pct = summary?.total > 0 ? Math.round((summary.active / summary.total) * 100) : 0;
          // Results for an older search (or none yet) aren't shown under the current one.
          const isCurrent = canSearch && results.key === searchKey;
          const shown = isCurrent ? results.customers : [];
          const selected = selectedCustomer?.id === selectedCustomerId
            ? selectedCustomer
            : shown.find((u) => u.id === selectedCustomerId) || null;
          const isPhone = sizeClass === "phone";
          // Phone: the list at /admin, one customer's details at /admin/customers/:id.
          const showList = !isPhone || selectedCustomerId == null;
          const showDetail = !isPhone || selectedCustomerId != null;

          const list = (
            <div id="vh2o-admin-customer-list" className="vh2o-admin-list">
              <div>
                <label htmlFor="vh2o-admin-user-search-input" style={styles.fieldLabel}>Find a customer</label>
                <input
                  id="vh2o-admin-user-search-input"
                  type="search"
                  autoComplete="off"
                  placeholder="Customer number or name (3+ characters)"
                  // Ready to type on the staff laptop (any window wider than a phone); not on a
                  // phone, where it would pop up the keyboard.
                  autoFocus={!isPhone && selectedCustomerId == null}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="vh2o-counter-search"
                  style={{ ...styles.input, marginBottom: 0 }}
                />
              </div>
              <div id="vh2o-admin-active-summary" className="vh2o-admin-muted">
                {summary ? `${summary.active} active / ${summary.total} total customers (${pct}%)` : "\u00a0"}
              </div>
              {nameRequests.length > 0 && (
                <section id="vh2o-admin-name-requests" aria-labelledby="vh2o-admin-name-requests-title"
                  style={{ ...styles.card, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div id="vh2o-admin-name-requests-title" style={{ fontWeight: 800 }}>
                    Name fixes to review ({nameRequests.length})
                  </div>
                  {nameRequests.map((request) => (
                    <div key={request.profileId} id={`vh2o-admin-name-request-${request.customerId}`}
                      style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                      <button id={`vh2o-admin-name-request-open-btn-${request.customerId}`} type="button"
                        onClick={() => navigate(`/admin/customers/${request.customerId}`)}
                        style={{ ...styles.linkBtn, fontSize: 14 }}>
                        #{request.customerId}
                      </button>
                      <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                        <span className="vh2o-admin-muted">{request.name}</span> → <strong>{request.requestedName}</strong>
                      </span>
                      <button id={`vh2o-admin-name-request-approve-btn-${request.customerId}`} type="button"
                        disabled={reviewingId != null} onClick={() => reviewFromList(request, true)}
                        style={{ ...styles.subtleBtn, color: "var(--vh2o-accent-soft)", opacity: reviewingId != null ? 0.6 : 1 }}>
                        Approve
                      </button>
                      <button id={`vh2o-admin-name-request-reject-btn-${request.customerId}`} type="button"
                        disabled={reviewingId != null} onClick={() => reviewFromList(request, false)}
                        style={{ ...styles.subtleBtn, opacity: reviewingId != null ? 0.6 : 1 }}>
                        Reject
                      </button>
                    </div>
                  ))}
                  {nameReviewError && (
                    <p id="vh2o-admin-name-requests-error" role="alert" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{nameReviewError}</p>
                  )}
                </section>
              )}
              {isAddingCustomer ? (
                <form id="vh2o-admin-add-customer-form" onSubmit={handleAddCustomer} className="vh2o-admin-add-customer">
                  <label htmlFor="vh2o-admin-add-customer-name-input" style={styles.fieldLabel}>Name</label>
                  <input
                    id="vh2o-admin-add-customer-name-input"
                    type="text"
                    autoComplete="off"
                    value={newCustomerName}
                    onChange={(e) => setNewCustomerName(e.target.value)}
                    style={styles.input}
                    required
                  />
                  <label htmlFor="vh2o-admin-add-customer-email-input" style={styles.fieldLabel}>Email (they sign in with it)</label>
                  <input
                    id="vh2o-admin-add-customer-email-input"
                    type="email"
                    autoComplete="off"
                    value={newCustomerEmail}
                    onChange={(e) => setNewCustomerEmail(e.target.value)}
                    style={styles.input}
                    required
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button id="vh2o-admin-add-customer-cancel-btn" type="button" onClick={cancelAddCustomer} className="vh2o-chip" style={{ flex: 1 }}>
                      Cancel
                    </button>
                    <button
                      id="vh2o-admin-add-customer-submit"
                      type="submit"
                      disabled={isSavingCustomer}
                      style={{ ...styles.loginBtn, flex: 1, marginTop: 0, opacity: isSavingCustomer ? 0.6 : 1 }}
                    >
                      {isSavingCustomer ? "Adding…" : "Add customer"}
                    </button>
                  </div>
                  {addCustomerError && (
                    <p id="vh2o-admin-add-customer-error" style={{ color: "var(--vh2o-danger)", fontSize: 12, marginTop: 8 }}>{addCustomerError}</p>
                  )}
                </form>
              ) : (
                <button id="vh2o-admin-add-customer-btn" type="button" className="vh2o-chip" onClick={() => setIsAddingCustomer(true)}>
                  + Add customer
                </button>
              )}
              <div className="vh2o-chip-row" role="group" aria-label="Filter customers">
                {[["all", "All"], ["active", "Active"], ["inactive", "Inactive"], ["nologin", "No login yet"]].map(([value, label]) => (
                  <button
                    key={value}
                    id={`vh2o-admin-filter-${value}`}
                    type="button"
                    className="vh2o-chip"
                    aria-pressed={adminFilter === value}
                    onClick={() => setAdminFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="vh2o-admin-sort">
                <label htmlFor="vh2o-admin-sort-select">Sort</label>
                <select id="vh2o-admin-sort-select" value={adminSort} onChange={(e) => setAdminSort(e.target.value)}>
                  <option value="name">Name</option>
                  <option value="gallons">Gallons</option>
                </select>
                {isCurrent && !results.error && (
                  <span id="vh2o-admin-customer-count" style={{ marginLeft: "auto" }}>
                    {results.totalMatches} of {summary?.total ?? "?"}
                  </span>
                )}
              </div>
              <div className="vh2o-admin-rows">
                {!canSearch ? (
                  <p id="vh2o-admin-user-search-hint" className="vh2o-admin-muted" style={{ padding: "20px 0" }}>
                    Type at least 3 characters of a name, email, or ID to look up a customer
                  </p>
                ) : !isCurrent ? (
                  <p id="vh2o-admin-customer-searching" className="vh2o-admin-muted" style={{ padding: "20px 0" }}>
                    Searching…
                  </p>
                ) : results.error ? (
                  <p id="vh2o-admin-customer-search-error" style={{ color: "var(--vh2o-danger)", padding: "20px 0" }}>
                    {results.error}
                  </p>
                ) : shown.length === 0 ? (
                  <p id="vh2o-admin-customer-empty" className="vh2o-admin-muted" style={{ padding: "20px 0" }}>
                    No customers match. Try a different name or filter.
                  </p>
                ) : shown.map((u) => {
                  const rowActive = isActiveCustomer(u);
                  return (
                    <div
                      key={u.id}
                      id={`vh2o-admin-customer-row-${u.id}`}
                      className="vh2o-admin-row"
                      aria-current={!isPhone && u.id === selectedCustomerId ? "true" : undefined}
                      {...buttonProps(() => navigate(`/admin/customers/${u.id}`))}
                    >
                      <span className="vh2o-admin-row-name">{u.name} <span className="vh2o-admin-muted">#{u.id}</span></span>
                      <span className="vh2o-admin-row-gallons">{u.gallons.toLocaleString()} gal</span>
                      <span className="vh2o-admin-row-email">{u.linkedTo ? `Linked to #${u.linkedTo}` : u.email || "No email yet"}</span>
                      <span className="vh2o-admin-row-meta">
                        {WATER_TYPE_LABELS[u.waterType] || "No water type"}
                        {" · "}
                        <span className={`vh2o-status-pill ${u.hasLogin || u.linkedTo ? (rowActive ? "is-active" : "is-inactive") : "is-nologin"}`}>
                          {u.hasLogin || u.linkedTo ? (rowActive ? "Active" : "Inactive") : u.anonymizedAt ? "Deleted" : "No login"}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );

          const detail = selected ? (
            <div id="vh2o-admin-customer-detail" className="vh2o-admin-detail-panel">
              {isPhone && (
                <button id="vh2o-admin-back-btn" type="button" className="vh2o-admin-back" onClick={() => navigate("/admin")}>
                  <ChevronLeft size={ICON_SIZE.inline + 2} aria-hidden="true" /> All customers
                </button>
              )}
              {addedNotice?.customerId === selected.id && (
                <p
                  id="vh2o-admin-add-customer-notice"
                  role="status"
                  style={{
                    margin: "0 0 12px", padding: "10px 12px", fontSize: 14,
                    borderRadius: "var(--vh2o-radius-control)",
                    background: addedNotice.sent ? "var(--vh2o-success-tint)" : "var(--vh2o-warning-tint)",
                    color: "var(--vh2o-text)",
                  }}
                >
                  {addedNotice.text}
                </p>
              )}
              <AdminUserRow
                key={selected.id}
                user={selected}
                onAdjust={handleAdjust}
                onUndo={handleUndo}
                autoFocusAmount={!isPhone}
                onViewHistory={openHistory}
                onUpdateWaterType={handleUpdateWaterType}
                onSetEmail={handleSetEmail}
                onLinkAccount={handleLinkAccount}
                onSetName={handleSetName}
                onReviewName={handleReviewName}
                onUnlinkAccount={handleUnlinkAccount}
                onOpenCustomer={(customerId) => navigate(`/admin/customers/${customerId}`)}
                onAnonymize={handleAnonymizeCustomer}
              />
            </div>
          ) : (
            <p id="vh2o-admin-customer-detail-empty" className="vh2o-admin-detail-panel vh2o-admin-placeholder">
              Find a customer to record a fill or a purchase.
            </p>
          );

          return (
            <div className="vh2o-admin-panels">
              {showList && list}
              {showDetail && detail}
            </div>
          );
        })()}
      </div>

      {/* Full transaction history sheet */}
      {historyUser && (
        <div
          id="vh2o-admin-history-overlay"
          style={{
            position: "absolute", inset: 0,
            background: "var(--vh2o-scrim)",
            display: "flex", alignItems: "flex-end",
            zIndex: 100,
          }}
          onClick={() => setHistoryUser(null)}
        >
          <div
            id="vh2o-admin-history-sheet"
            ref={historySheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Transaction history"
            style={{
              width: "100%",
              maxHeight: "70vh",
              overflowY: "auto",
              background: "var(--vh2o-sheet)",
              borderTop: "1px solid var(--vh2o-border-strong)",
              borderRadius: "20px 20px 0 0",
              padding: "20px 16px 36px",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div id="vh2o-admin-history-title" style={{ ...styles.sectionTitle, marginBottom: 4 }}>
              Full history: {historyUser.name}
            </div>
            {historyLoading && (
              <p style={{ color: "var(--vh2o-text-subtle)" }}>Loading…</p>
            )}
            {historyError && (
              <p style={{ color: "var(--vh2o-danger)" }}>{historyError}</p>
            )}
            {!historyLoading && !historyError && historyTransactions.length === 0 && (
              <p id="vh2o-admin-history-empty" style={{ color: "var(--vh2o-text-subtle)" }}>No transactions yet</p>
            )}
            {!historyLoading && (() => {
              // Entries already reversed by a correction can't be corrected again.
              const correctedIds = new Set(historyTransactions.map((t) => t.correctsTransactionId).filter(Boolean));
              return historyTransactions.map((tx) => {
                const corrected = correctedIds.has(tx.id);
                const correctable = (tx.kind === "purchase" || tx.kind === "fill") && !corrected;
                return (
                  <div id={`vh2o-admin-history-row-${tx.id}`} key={tx.id} style={styles.notificationCard}>
                    <div style={{ flex: 1 }}>
                      <div style={{ ...styles.notificationTitle, color: tx.type === "credit" ? "var(--vh2o-accent-soft)" : "var(--vh2o-danger)" }}>
                        {tx.type === "credit"
                          ? <Plus size={ICON_SIZE.inline} aria-hidden="true" style={{ verticalAlign: "-2px" }} />
                          : <Minus size={ICON_SIZE.inline} aria-hidden="true" style={{ verticalAlign: "-2px" }} />}
                        {" "}{ledgerLabel(tx.kind, tx.amount)} {Math.abs(tx.amount)} gal
                        {corrected && (
                          <span id={`vh2o-admin-history-corrected-${tx.id}`} className="vh2o-status-pill is-nologin" style={{ marginLeft: 8 }}>
                            Corrected
                          </span>
                        )}
                      </div>
                      <div style={styles.notificationTime}>{tx.displayTime}</div>
                      <div style={styles.notificationDetails}>Balance: {tx.previousBalance} → {tx.newBalance}</div>
                      {tx.note && <div style={{ ...styles.notificationDetails, fontStyle: "italic" }}>{tx.note}</div>}
                      {correctable && correctingId !== tx.id && (
                        <button
                          id={`vh2o-admin-history-correct-btn-${tx.id}`}
                          type="button"
                          onClick={() => startCorrection(tx)}
                          style={{
                            marginTop: 6, border: "none", background: "transparent", padding: 0,
                            color: "var(--vh2o-accent)", textDecoration: "underline", fontSize: 12,
                            fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                          }}
                        >
                          Correct a mistake…
                        </button>
                      )}
                      {correctingId === tx.id && (
                        <form id={`vh2o-admin-history-correct-form-${tx.id}`} onSubmit={submitCorrection} style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                          <p style={{ margin: 0, fontSize: 12, color: "var(--vh2o-text-muted)" }}>
                            This reverses the entry: {tx.amount > 0 ? "removes" : "gives back"} {Math.abs(tx.amount)} gallons, recorded as a correction.
                          </p>
                          <label htmlFor={`vh2o-admin-history-correct-note-${tx.id}`} style={{ ...styles.fieldLabel, marginBottom: 0 }}>
                            Why? (required)
                          </label>
                          <input
                            id={`vh2o-admin-history-correct-note-${tx.id}`}
                            type="text"
                            value={correctionNote}
                            onChange={(e) => setCorrectionNote(e.target.value)}
                            style={{ ...styles.input, padding: "6px", marginBottom: 0 }}
                            required
                          />
                          <div style={{ display: "flex", gap: 8 }}>
                            <button
                              id={`vh2o-admin-history-correct-cancel-${tx.id}`}
                              type="button"
                              onClick={() => setCorrectingId(null)}
                              disabled={isCorrecting}
                              className="vh2o-chip"
                              style={{ flex: 1 }}
                            >
                              Cancel
                            </button>
                            <button
                              id={`vh2o-admin-history-correct-submit-${tx.id}`}
                              type="submit"
                              disabled={isCorrecting || !correctionNote.trim()}
                              style={{ ...styles.loginBtn, flex: 1, marginTop: 0, opacity: isCorrecting || !correctionNote.trim() ? 0.6 : 1 }}
                            >
                              {isCorrecting ? "Correcting…" : "Record correction"}
                            </button>
                          </div>
                          {correctionError && (
                            <p id="vh2o-admin-history-correct-error" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{correctionError}</p>
                          )}
                        </form>
                      )}
                    </div>
                  </div>
                );
              });
            })()}
            <button
              id="vh2o-admin-history-close-btn"
              onClick={() => setHistoryUser(null)}
              style={{
                padding: "12px",
                background: "var(--vh2o-surface-subtle)",
                border: "1px solid var(--vh2o-border)",
                borderRadius: 14, color: "var(--vh2o-text-muted)",
                fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
