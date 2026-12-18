import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "../../userContext";
import { biometryLabel } from "../../lib/biometrics";
import { styles } from "../../styles";
import PrivacyPolicyLink from "../../components/PrivacyPolicyLink";

// Settings tab: log in/out, the biometric lock toggle, and (customers) asking staff to fix the
// name on their account, which changes only once staff approve it. (Staff add customers from the
// customer panel on Home.)
export default function SettingsTab() {
  const {
    currentUser, logout, requestNameChange,
    biometricAvailable, biometryType, biometricLockEnabled, enableBiometricLock, disableBiometricLock,
  } = useUser();
  const navigate = useNavigate();
  const [biometricSettingsError, setBiometricSettingsError] = useState("");
  const isCustomer = Boolean(currentUser && currentUser.role !== "admin");
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);

  const submitNameRequest = async (name) => {
    setNameError("");
    setIsSavingName(true);
    const result = await requestNameChange(name);
    setIsSavingName(false);
    if (!result.ok) {
      setNameError(result.message || "Couldn't send that");
      return;
    }
    setNameDraft("");
  };

  const handleBiometricToggle = async () => {
    setBiometricSettingsError("");
    if (biometricLockEnabled) {
      disableBiometricLock();
      return;
    }
    const result = await enableBiometricLock();
    if (result !== true) {
      setBiometricSettingsError(result || "Unable to turn on biometric unlock");
    }
  };

  return (
    <div id="vh2o-settings-section" className="vh2o-settings" style={styles.rewardsList}>
      <div id="vh2o-settings-title" style={styles.sectionTitle}>Settings</div>
      {!currentUser && (
        <button id="vh2o-settings-login-btn" onClick={() => navigate("/login")} style={styles.loginBtn}>Login</button>
      )}
      {isCustomer && (
        <section id="vh2o-settings-name" aria-labelledby="vh2o-settings-name-title" style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 8, maxWidth: 440 }}>
          <div id="vh2o-settings-name-title" style={styles.sectionTitle}>Your name</div>
          <p id="vh2o-settings-name-current" style={{ color: "var(--vh2o-text-muted)" }}>{currentUser.name}</p>
          {currentUser.requestedName ? (
            <>
              <p id="vh2o-settings-name-pending" role="status" style={{ color: "var(--vh2o-text-subtle)" }}>
                You asked us to change it to &ldquo;{currentUser.requestedName}&rdquo;. Staff will update it soon.
              </p>
              <button id="vh2o-settings-name-cancel-btn" type="button" disabled={isSavingName}
                onClick={() => submitNameRequest("")}
                style={{ ...styles.secondaryBtn, alignSelf: "flex-start", opacity: isSavingName ? 0.6 : 1 }}>
                Cancel the request
              </button>
            </>
          ) : (
            <form id="vh2o-settings-name-form" onSubmit={(e) => { e.preventDefault(); void submitNameRequest(nameDraft); }}
              style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label htmlFor="vh2o-settings-name-input" style={{ ...styles.fieldLabel, marginBottom: 0 }}>
                Name misspelled? Tell us the right one and staff will update it.
              </label>
              <input
                id="vh2o-settings-name-input"
                type="text"
                autoComplete="name"
                maxLength={80}
                value={nameDraft}
                onChange={(e) => { setNameDraft(e.target.value); setNameError(""); }}
                style={{ ...styles.input, marginBottom: 0 }}
              />
              <button id="vh2o-settings-name-submit-btn" type="submit" disabled={isSavingName || !nameDraft.trim()}
                style={{ ...styles.secondaryBtn, alignSelf: "flex-start", opacity: isSavingName || !nameDraft.trim() ? 0.6 : 1 }}>
                {isSavingName ? "Sending…" : "Send to staff"}
              </button>
            </form>
          )}
          {nameError && (
            <p id="vh2o-settings-name-error" role="alert" style={{ color: "var(--vh2o-danger)" }}>{nameError}</p>
          )}
        </section>
      )}
      {currentUser && biometricAvailable && (
        <div style={{ marginTop: 20 }}>
          <div id="vh2o-settings-biometric-title" style={styles.sectionTitle}>{biometryLabel(biometryType)}</div>
          <p style={{ color: "var(--vh2o-text-subtle)", marginBottom: 10 }}>
            {biometricLockEnabled
              ? `Your account is locked behind ${biometryLabel(biometryType)} every time the app opens.`
              : `Skip unlocking manually -- use ${biometryLabel(biometryType)} instead.`}
          </p>
          <button id="vh2o-settings-biometric-toggle-btn" onClick={handleBiometricToggle} style={styles.loginBtn}>
            {biometricLockEnabled ? `Turn off ${biometryLabel(biometryType)}` : `Turn on ${biometryLabel(biometryType)}`}
          </button>
          {biometricSettingsError && (
            <p id="vh2o-settings-biometric-error" style={{ color: "var(--vh2o-danger)", marginTop: 10 }}>{biometricSettingsError}</p>
          )}
        </div>
      )}
      {currentUser && <button id="vh2o-settings-logout-btn" onClick={logout} style={styles.loginBtn}>Logout</button>}
      <PrivacyPolicyLink id="vh2o-settings-privacy-link" />
    </div>
  );
}
