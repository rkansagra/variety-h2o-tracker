import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { ICON_SIZE } from "../lib/ui";
import { isActiveCustomer } from "../lib/customers";
import { FILL_SIZES, PACKAGE_SIZES, UNDO_SECONDS } from "../lib/counter";
import { styles } from "../styles";

// One customer's admin card, counter first (ROADMAP item F): balance, the amount with quick
// buttons, and Filled/Bought, which save at once and offer Undo for a few seconds instead of a
// confirmation step. Undo records a correction (the ledger is never edited), which the customer
// sees. Water type, sign-in email, linked accounts, full history, and data deletion are folded
// under "Customer details".
export default function AdminUserRow({
  user, onAdjust, onUndo, onViewHistory, onUpdateWaterType, onSetEmail, onAnonymize,
  onLinkAccount, onUnlinkAccount, onOpenCustomer, onSetName, onReviewName, autoFocusAmount = false,
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [adjustError, setAdjustError] = useState("");
  // The entry just saved: { kind, amount, previousBalance, newBalance, transactionId, secondsLeft }.
  const [lastEntry, setLastEntry] = useState(null);
  const [undoState, setUndoState] = useState(""); // "", "undoing", "undone"
  const [undoError, setUndoError] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Sign-in email for a customer with no login yet. Signing in with a code sent to it links them.
  const [emailDraft, setEmailDraft] = useState(user.email || "");
  const [emailError, setEmailError] = useState("");
  // After a save: null, or { sent } (whether the welcome email went out).
  const [emailSaved, setEmailSaved] = useState(null);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  // Deleting a customer's data can't be undone, so it takes typing their customer ID.
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  // Fixing the name: staff type it, or approve the one the customer asked for.
  const [nameDraft, setNameDraft] = useState(user.name || "");
  const [nameError, setNameError] = useState("");
  const [nameBusy, setNameBusy] = useState(false);
  const runNameEdit = async (edit) => {
    if (nameBusy) return;
    setNameError("");
    setNameBusy(true);
    const result = await edit();
    setNameBusy(false);
    if (!result.ok) setNameError(result.message || "Unable to change the name");
    return result;
  };
  // Linked accounts (one customer, several numbers under one login): the number to link, and
  // which link is being saved.
  const [linkDraft, setLinkDraft] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkBusy, setLinkBusy] = useState(null);
  const linkedAccounts = user.linkedAccounts || [];
  const deleteConfirmed = deleteConfirmText.trim() === String(user.id);

  const parsedAmount = /^\d+$/.test(amount.trim()) ? parseInt(amount, 10) : NaN;
  const validAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const overBalance = validAmount && parsedAmount > user.gallons;
  const undoOpen = Boolean(lastEntry && lastEntry.secondsLeft > 0 && lastEntry.transactionId && undoState !== "undone");

  // Counts Undo down once a second, then retires the bar.
  useEffect(() => {
    if (!lastEntry || lastEntry.secondsLeft <= 0) return undefined;
    const timer = setTimeout(() => {
      setLastEntry((entry) => (entry ? { ...entry, secondsLeft: entry.secondsLeft - 1 } : entry));
    }, 1000);
    return () => clearTimeout(timer);
  }, [lastEntry]);

  const addFill = (size) => setAmount(String((validAmount ? parsedAmount : 0) + size));

  const submit = async (direction) => {
    if (!validAmount || isSaving || (direction === "debit" && overBalance)) {
      return;
    }
    const delta = direction === "credit" ? parsedAmount : -parsedAmount;
    // The balance before this entry, read before the save (which refreshes `user`).
    const previousBalance = user.gallons;
    setIsSaving(true);
    setAdjustError("");
    setUndoError("");
    const result = await onAdjust(user, delta, note.trim());
    setIsSaving(false);
    if (!result.ok) {
      setAdjustError(result.message || "Unable to apply this change");
      return;
    }
    setLastEntry({
      kind: direction === "credit" ? "Bought" : "Filled",
      amount: parsedAmount,
      previousBalance,
      newBalance: result.newBalance ?? previousBalance + delta,
      transactionId: result.transactionId ?? null,
      secondsLeft: UNDO_SECONDS,
    });
    setUndoState("");
    setAmount("");
    setNote("");
  };

  const undo = async () => {
    if (!undoOpen || undoState === "undoing") return;
    setUndoState("undoing");
    setUndoError("");
    const result = await onUndo(lastEntry.transactionId);
    if (!result.ok) {
      setUndoState("");
      setUndoError(result.message || "Unable to undo. Use Full history to correct it.");
      return;
    }
    setUndoState("undone");
  };

  const handleSaveEmail = async (e) => {
    e.preventDefault();
    setEmailError("");
    setEmailSaved(null);
    setIsSavingEmail(true);
    const result = await onSetEmail(user, emailDraft.trim());
    setIsSavingEmail(false);
    if (!result.ok) {
      setEmailError(result.message || "Unable to save the email");
      return;
    }
    setEmailSaved({ sent: Boolean(result.welcomeEmailSent) });
  };

  const handleLink = async (e) => {
    e.preventDefault();
    const customerId = parseInt(linkDraft, 10);
    if (!Number.isFinite(customerId) || linkBusy) return;
    setLinkError("");
    setLinkBusy("link");
    const result = await onLinkAccount(user, customerId);
    setLinkBusy(null);
    if (!result.ok) {
      setLinkError(result.message || "Unable to link that account");
      return;
    }
    setLinkDraft("");
  };

  const handleUnlink = async (customerId) => {
    if (linkBusy) return;
    setLinkError("");
    setLinkBusy(customerId);
    const result = await onUnlinkAccount(customerId);
    setLinkBusy(null);
    if (!result.ok) {
      setLinkError(result.message || "Unable to unlink that account");
    }
  };

  const cancelDelete = () => {
    setIsConfirmingDelete(false);
    setDeleteConfirmText("");
    setDeleteError("");
  };

  const handleDelete = async () => {
    if (!deleteConfirmed) {
      return;
    }
    setDeleteError("");
    setIsDeleting(true);
    const result = await onAnonymize(user);
    setIsDeleting(false);
    if (!result.ok) {
      setDeleteError(result.message || "Unable to delete this customer's data");
      return;
    }
    cancelDelete();
  };

  const active = isActiveCustomer(user);
  const lastActivity = user.lastTransactionAt ? new Date(user.lastTransactionAt).toLocaleDateString() : "None yet";

  const chipStyle = { ...styles.subtleBtn, minWidth: 56, fontVariantNumeric: "tabular-nums" };

  return (
    <div id={`vh2o-admin-user-card-${user.id}`} className="vh2o-admin-detail" style={{ ...styles.rewardCard, flexDirection: "column", alignItems: "stretch", gap: 12 }}>
      <div className="vh2o-admin-detail-head">
        <div style={{ minWidth: 0 }}>
          <div id={`vh2o-admin-user-name-${user.id}`} className="vh2o-admin-detail-name">{user.name}</div>
          <div className="vh2o-admin-muted">
            #{user.id} · {user.linkedTo ? `Linked to #${user.linkedTo}` : user.email || "No email yet"}
          </div>
          <div className="vh2o-admin-detail-facts" style={{ marginTop: 6 }}>
            <span
              id={`vh2o-admin-user-status-${user.id}`}
              className={`vh2o-status-pill ${active ? "is-active" : "is-inactive"}`}
            >
              {active ? "Active" : "Inactive"}
            </span>
            {user.anonymizedAt ? (
              <span id={`vh2o-admin-user-data-deleted-${user.id}`} className="vh2o-status-pill is-nologin">
                Data deleted {new Date(user.anonymizedAt).toLocaleDateString()}
              </span>
            ) : (
              !user.hasLogin && !user.linkedTo && <span className="vh2o-status-pill is-nologin">No login yet</span>
            )}
          </div>
        </div>
        <div id={`vh2o-admin-user-gallons-${user.id}`} className="vh2o-admin-detail-balance">
          <span className="vh2o-admin-detail-gallons">{user.gallons.toLocaleString()}</span>
          <span className="vh2o-admin-muted">gallons</span>
        </div>
      </div>

      {!user.anonymizedAt && (
        <div id={`vh2o-admin-user-counter-${user.id}`} className="vh2o-counter">
          <div className="vh2o-counter-amount">
            <label htmlFor={`vh2o-admin-user-amount-input-${user.id}`} style={{ ...styles.fieldLabel, marginBottom: 0 }}>Gallons</label>
            <input
              id={`vh2o-admin-user-amount-input-${user.id}`}
              aria-label={`Gallons for ${user.name || user.email}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              // Only wider than a phone (staff use a laptop), where focusing doesn't pop a keyboard
              // up over the card.
              autoFocus={autoFocusAmount}
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
              className="vh2o-counter-input"
              style={{ ...styles.input, marginBottom: 0 }}
            />
          </div>
          <div className="vh2o-counter-quick">
            <div className="vh2o-counter-quick-group" role="group" aria-label="Add a jug">
              <span className="vh2o-admin-muted">Fill</span>
              {FILL_SIZES.map((size) => (
                <button key={size} id={`vh2o-admin-user-quick-fill-${size}-${user.id}`} type="button"
                  aria-label={`Add ${size} gallon${size === 1 ? "" : "s"}`}
                  onClick={() => addFill(size)} style={chipStyle}>
                  +{size}
                </button>
              ))}
            </div>
            <div className="vh2o-counter-quick-group" role="group" aria-label="Prepaid package">
              <span className="vh2o-admin-muted">Buy</span>
              {PACKAGE_SIZES.map((size) => (
                <button key={size} id={`vh2o-admin-user-quick-buy-${size}-${user.id}`} type="button"
                  aria-label={`Set ${size} gallons`}
                  onClick={() => setAmount(String(size))} style={chipStyle}>
                  {size}
                </button>
              ))}
              <button id={`vh2o-admin-user-amount-clear-${user.id}`} type="button"
                onClick={() => setAmount("")} disabled={!amount}
                style={{ ...styles.linkBtn, fontSize: 14, opacity: amount ? 1 : 0.5 }}>
                Clear
              </button>
            </div>
          </div>
          <div>
            <label htmlFor={`vh2o-admin-user-note-input-${user.id}`} style={styles.fieldLabel}>Note (optional; the customer sees it)</label>
            <input
              id={`vh2o-admin-user-note-input-${user.id}`}
              aria-label={`Note for ${user.name || user.email}`}
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              style={{ ...styles.input, marginBottom: 0 }}
            />
          </div>
          <div className="vh2o-counter-actions">
            <button
              id={`vh2o-admin-user-debit-btn-${user.id}`}
              type="button"
              onClick={() => submit("debit")}
              disabled={!validAmount || overBalance || isSaving}
              style={{ ...styles.secondaryBtn, opacity: !validAmount || overBalance || isSaving ? 0.5 : 1 }}
            >
              Filled: take off {validAmount ? parsedAmount.toLocaleString() : ""}
            </button>
            <button
              id={`vh2o-admin-user-credit-btn-${user.id}`}
              type="button"
              onClick={() => submit("credit")}
              disabled={!validAmount || isSaving}
              style={{ ...styles.loginBtn, opacity: !validAmount || isSaving ? 0.5 : 1 }}
            >
              Bought: add {validAmount ? parsedAmount.toLocaleString() : ""}
            </button>
          </div>
          {overBalance && (
            <p id={`vh2o-admin-user-over-balance-${user.id}`} className="vh2o-admin-muted" style={{ margin: 0 }}>
              Only {user.gallons.toLocaleString()} gallons left, so this can&apos;t be a fill.
            </p>
          )}
          {adjustError && (
            <p id={`vh2o-admin-user-adjust-error-${user.id}`} role="alert" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 13 }}>{adjustError}</p>
          )}
          {lastEntry && (lastEntry.secondsLeft > 0 || undoState === "undone") && (
            <div id={`vh2o-admin-user-undo-bar-${user.id}`} className="vh2o-counter-undo" role="status">
              <span style={{ flex: 1, minWidth: 0 }}>
                {undoState === "undone"
                  ? <>Undone. Balance back to {lastEntry.previousBalance.toLocaleString()}.</>
                  : <>{lastEntry.kind} {lastEntry.amount.toLocaleString()} gal. {lastEntry.previousBalance.toLocaleString()} → {lastEntry.newBalance.toLocaleString()}</>}
              </span>
              {undoState !== "undone" && (lastEntry.transactionId ? (
                <button id={`vh2o-admin-user-undo-btn-${user.id}`} type="button" onClick={undo}
                  disabled={undoState === "undoing"} style={{ ...styles.subtleBtn, whiteSpace: "nowrap" }}>
                  {undoState === "undoing" ? "Undoing…" : `Undo (${lastEntry.secondsLeft}s)`}
                </button>
              ) : (
                <span className="vh2o-admin-muted">To fix it, use Full history.</span>
              ))}
            </div>
          )}
          {undoError && (
            <p id={`vh2o-admin-user-undo-error-${user.id}`} role="alert" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 13 }}>{undoError}</p>
          )}
        </div>
      )}

      <button
        id={`vh2o-admin-user-details-toggle-${user.id}`}
        type="button"
        className="vh2o-counter-details-toggle"
        aria-expanded={detailsOpen}
        aria-controls={`vh2o-admin-user-details-${user.id}`}
        onClick={() => setDetailsOpen((open) => !open)}
      >
        <span>Customer details</span>
        <span className="vh2o-admin-muted" style={{ fontWeight: 400 }}>name, water type, email, linked accounts, history, delete</span>
        <ChevronDown size={ICON_SIZE.md} aria-hidden="true" className="vh2o-counter-chevron" />
      </button>
      {detailsOpen && (
      <div id={`vh2o-admin-user-details-${user.id}`} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="vh2o-admin-detail-facts">
        {user.memberSince && <span className="vh2o-admin-muted">Member since {user.memberSince}</span>}
        <span className="vh2o-admin-muted">Last activity {lastActivity}</span>
        <button
          id={`vh2o-admin-user-history-btn-${user.id}`}
          type="button"
          onClick={() => onViewHistory(user)}
          style={{ ...styles.subtleBtn, whiteSpace: "nowrap" }}
        >
          Full history
        </button>
      </div>
      {!user.anonymizedAt && (
        <div id={`vh2o-admin-user-name-edit-${user.id}`} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {user.requestedName && (
            <div id={`vh2o-admin-user-name-request-${user.id}`} role="status"
              style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: 8, borderRadius: 10, background: "var(--vh2o-warning-tint)" }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                Asked to be called <strong>{user.requestedName}</strong>
              </span>
              <button id={`vh2o-admin-user-name-approve-btn-${user.id}`} type="button" disabled={nameBusy}
                onClick={() => runNameEdit(() => onReviewName(user.profileId, true)).then((r) => r?.ok && setNameDraft(user.requestedName))}
                style={{ ...styles.subtleBtn, color: "var(--vh2o-accent-soft)" }}>
                Approve
              </button>
              <button id={`vh2o-admin-user-name-reject-btn-${user.id}`} type="button" disabled={nameBusy}
                onClick={() => runNameEdit(() => onReviewName(user.profileId, false))}
                style={styles.subtleBtn}>
                Reject
              </button>
            </div>
          )}
          <form id={`vh2o-admin-user-name-form-${user.id}`}
            onSubmit={(e) => { e.preventDefault(); void runNameEdit(() => onSetName(user, nameDraft.trim())); }}
            style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <label htmlFor={`vh2o-admin-user-name-input-${user.id}`} style={{ ...styles.fieldLabel, marginBottom: 0 }}>Name</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id={`vh2o-admin-user-name-input-${user.id}`}
                type="text"
                autoComplete="off"
                maxLength={80}
                value={nameDraft}
                onChange={(e) => { setNameDraft(e.target.value); setNameError(""); }}
                style={{ ...styles.input, padding: "6px", marginBottom: 0, flex: 1, minWidth: 0 }}
              />
              <button id={`vh2o-admin-user-name-save-btn-${user.id}`} type="submit"
                disabled={nameBusy || !nameDraft.trim() || nameDraft.trim() === user.name}
                style={{ ...styles.subtleBtn, color: "var(--vh2o-accent-soft)", opacity: nameBusy || !nameDraft.trim() || nameDraft.trim() === user.name ? 0.6 : 1 }}>
                {nameBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
          {nameError && (
            <p id={`vh2o-admin-user-name-error-${user.id}`} role="alert" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{nameError}</p>
          )}
        </div>
      )}
      <label htmlFor={`vh2o-admin-user-water-type-select-${user.id}`} style={{ ...styles.fieldLabel, marginBottom: -4 }}>Water type</label>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <select
          id={`vh2o-admin-user-water-type-select-${user.id}`}
          aria-label={`Water type for ${user.name || user.email}`}
          value={user.waterType || ""}
          onChange={(e) => onUpdateWaterType(user, e.target.value || null)}
          style={{ ...styles.input, marginBottom: 0, padding: "6px", flex: 1 }}
        >
          <option value="">No water type</option>
          <option value="purified">Purified</option>
          <option value="remineralized">Remineralized</option>
          <option value="alkaline">Alkaline</option>
        </select>
      </div>
      {!user.hasLogin && !user.linkedTo && !user.anonymizedAt && (
        <form id={`vh2o-admin-user-email-form-${user.id}`} onSubmit={handleSaveEmail} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label htmlFor={`vh2o-admin-user-email-input-${user.id}`} style={{ ...styles.fieldLabel, marginBottom: 0 }}>
            Email for app sign-in
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              id={`vh2o-admin-user-email-input-${user.id}`}
              type="email"
              autoComplete="off"
              value={emailDraft}
              onChange={(e) => { setEmailDraft(e.target.value); setEmailSaved(null); }}
              style={{ ...styles.input, padding: "6px", marginBottom: 0, flex: 1, minWidth: 0 }}
            />
            <button
              id={`vh2o-admin-user-email-save-btn-${user.id}`}
              type="submit"
              disabled={isSavingEmail || !emailDraft.trim() || emailDraft.trim() === (user.email || "")}
              style={{
                ...styles.subtleBtn,
                color: "var(--vh2o-accent-soft)",
                opacity: isSavingEmail || !emailDraft.trim() || emailDraft.trim() === (user.email || "") ? 0.6 : 1,
              }}
            >
              {isSavingEmail ? "Saving…" : "Save"}
            </button>
          </div>
          {emailSaved && (
            <p
              id={`vh2o-admin-user-email-saved-${user.id}`}
              role="status"
              style={{ margin: 0, color: emailSaved.sent ? "var(--vh2o-success)" : "var(--vh2o-warning)", fontSize: 12 }}
            >
              {emailSaved.sent
                ? "Saved. We emailed them how to sign in with a code."
                : "Saved, but the welcome email didn't go out. Tell them to sign in at varietyh2o.com with this email."}
            </p>
          )}
          {emailError && (
            <p id={`vh2o-admin-user-email-error-${user.id}`} style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{emailError}</p>
          )}
        </form>
      )}
      {!user.anonymizedAt && (
        <div id={`vh2o-admin-user-linked-${user.id}`} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ ...styles.fieldLabel, marginBottom: 0 }}>Linked accounts</span>
          {user.linkedTo ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <span className="vh2o-admin-muted">
                Linked to{" "}
                <button id={`vh2o-admin-user-linked-to-btn-${user.id}`} type="button"
                  onClick={() => onOpenCustomer(user.linkedTo)} style={{ ...styles.linkBtn, fontSize: 14 }}>
                  #{user.linkedTo}
                </button>
                , which holds the sign-in email. The customer sees both accounts.
              </span>
              <button id={`vh2o-admin-user-unlink-self-btn-${user.id}`} type="button"
                onClick={() => handleUnlink(user.id)} disabled={Boolean(linkBusy)}
                style={{ ...styles.subtleBtn, opacity: linkBusy ? 0.6 : 1 }}>
                {linkBusy === user.id ? "Unlinking…" : "Unlink"}
              </button>
            </div>
          ) : (
            <>
              <span className="vh2o-admin-muted">
                The same customer&apos;s other numbers (another water type, say). Their sign-in shows each
                account&apos;s balance and history.
              </span>
              {linkedAccounts.map((customerId) => (
                <div key={customerId} id={`vh2o-admin-user-linked-row-${user.id}-${customerId}`}
                  style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button id={`vh2o-admin-user-linked-open-btn-${user.id}-${customerId}`} type="button"
                    onClick={() => onOpenCustomer(customerId)} style={{ ...styles.linkBtn, fontSize: 14, flex: 1, textAlign: "left" }}>
                    #{customerId}
                  </button>
                  <button id={`vh2o-admin-user-unlink-btn-${user.id}-${customerId}`} type="button"
                    onClick={() => handleUnlink(customerId)} disabled={Boolean(linkBusy)}
                    style={{ ...styles.subtleBtn, opacity: linkBusy ? 0.6 : 1 }}>
                    {linkBusy === customerId ? "Unlinking…" : "Unlink"}
                  </button>
                </div>
              ))}
              <form id={`vh2o-admin-user-link-form-${user.id}`} onSubmit={handleLink} style={{ display: "flex", gap: 8 }}>
                <input
                  id={`vh2o-admin-user-link-input-${user.id}`}
                  aria-label={`Customer number to link to #${user.id}`}
                  placeholder="Customer #"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={linkDraft}
                  onChange={(e) => { setLinkDraft(e.target.value.replace(/[^\d]/g, "")); setLinkError(""); }}
                  style={{ ...styles.input, padding: "6px", marginBottom: 0, flex: 1, minWidth: 0 }}
                />
                <button id={`vh2o-admin-user-link-btn-${user.id}`} type="submit" disabled={!linkDraft || Boolean(linkBusy)}
                  style={{ ...styles.subtleBtn, color: "var(--vh2o-accent-soft)", opacity: !linkDraft || linkBusy ? 0.6 : 1 }}>
                  {linkBusy === "link" ? "Linking…" : "Link"}
                </button>
              </form>
            </>
          )}
          {linkError && (
            <p id={`vh2o-admin-user-link-error-${user.id}`} role="alert" style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{linkError}</p>
          )}
        </div>
      )}
      {!user.anonymizedAt && !isConfirmingDelete && (
        <button
          id={`vh2o-admin-user-delete-data-btn-${user.id}`}
          type="button"
          onClick={() => setIsConfirmingDelete(true)}
          style={{ ...styles.linkBtn, color: "var(--vh2o-danger)", fontSize: 14, alignSelf: "flex-start", minHeight: 44 }}
        >
          Delete personal data…
        </button>
      )}
      {!user.anonymizedAt && isConfirmingDelete && (
        <div
          id={`vh2o-admin-user-delete-data-confirm-${user.id}`}
          style={{ display: "flex", flexDirection: "column", gap: 8, padding: 10, borderRadius: 10, border: "1px solid var(--vh2o-danger)", background: "var(--vh2o-danger-tint)" }}
        >
          <p style={{ margin: 0, fontSize: 12, color: "var(--vh2o-text-muted)" }}>
            For an account-deletion request. This removes the customer's name and email, deletes
            their login, and forfeits any remaining balance ({user.gallons.toLocaleString()} gallons).
            Their transactions are kept for records, no longer linked to them. This can't be undone.
          </p>
          <label htmlFor={`vh2o-admin-user-delete-data-input-${user.id}`} style={{ ...styles.fieldLabel, marginBottom: -4 }}>
            Type the customer ID ({user.id}) to confirm
          </label>
          <input
            id={`vh2o-admin-user-delete-data-input-${user.id}`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            style={{ ...styles.input, padding: "6px", marginBottom: 0 }}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button
              id={`vh2o-admin-user-delete-data-cancel-btn-${user.id}`}
              type="button"
              onClick={cancelDelete}
              disabled={isDeleting}
              style={{ ...styles.subtleBtn, flex: 1 }}
            >
              Cancel
            </button>
            <button
              id={`vh2o-admin-user-delete-data-confirm-btn-${user.id}`}
              type="button"
              onClick={handleDelete}
              disabled={!deleteConfirmed || isDeleting}
              style={{
                ...styles.dangerBtn, flex: 1,
                cursor: deleteConfirmed ? "pointer" : "not-allowed",
                opacity: !deleteConfirmed || isDeleting ? 0.6 : 1,
              }}
            >
              {isDeleting ? "Deleting…" : "Delete data"}
            </button>
          </div>
          {deleteError && (
            <p id={`vh2o-admin-user-delete-data-error-${user.id}`} style={{ margin: 0, color: "var(--vh2o-danger)", fontSize: 12 }}>{deleteError}</p>
          )}
        </div>
      )}
      </div>
      )}
    </div>
  );
}
