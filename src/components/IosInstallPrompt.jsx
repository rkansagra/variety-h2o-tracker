import { useState } from "react";
import { Ellipsis, Share, SquarePlus } from "lucide-react";
import { styles } from "../styles";
import { ICON_SIZE } from "../lib/ui";

const stepIcon = {
  width: 36, height: 36, flexShrink: 0, borderRadius: 10, display: "grid", placeItems: "center",
  background: "var(--vh2o-accent-tint)", color: "var(--vh2o-accent-soft)",
};

// Shown in place of the customer sign-in form on an iPhone or iPad that hasn't installed the web
// app yet (see iosInstallState in lib/install.js): install first, then sign in once, in the app.
// Skippable: "Continue in the browser" goes to the normal sign-in, since some people can't
// install (an in-app browser has no "Add to Home Screen") or won't.
export default function IosInstallPrompt({ onSkip }) {
  const [showSteps, setShowSteps] = useState(false);

  return (
    <section id="vh2o-login-install" aria-labelledby="vh2o-login-install-title">
      <h1 id="vh2o-login-install-title" style={styles.pageTitle}>Add Variety H2O to your Home Screen</h1>
      <p style={{ ...styles.pageSubtitle, fontSize: 15, lineHeight: "22px", margin: "6px 0 20px" }}>
        It opens like an app, and you stay signed in. Add it first, then sign in from the Home Screen
        icon: signing in here in the browser won&apos;t carry over to it.
      </p>

      {!showSteps ? (
        <button id="vh2o-login-install-show-steps-btn" type="button" onClick={() => setShowSteps(true)} style={styles.loginBtn}>
          Show me how
        </button>
      ) : (
        <ol id="vh2o-login-install-steps" style={{ ...styles.listCard, listStyle: "none", margin: 0, padding: 0 }}>
          <li style={styles.listRow}>
            <span style={stepIcon} aria-hidden="true"><Share size={ICON_SIZE.md} /></span>
            <span style={{ fontSize: 15, color: "var(--vh2o-text)" }}>
              <strong>1.</strong> Tap the <strong>Share</strong> button. In Safari it may be under
              the <Ellipsis size={ICON_SIZE.inline} aria-label="three dots" style={{ verticalAlign: "middle" }} /> button.
            </span>
          </li>
          <li style={{ ...styles.listRow, ...styles.listDivider }}>
            <span style={stepIcon} aria-hidden="true"><SquarePlus size={ICON_SIZE.md} /></span>
            <span style={{ fontSize: 15, color: "var(--vh2o-text)" }}>
              <strong>2.</strong> Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </span>
          </li>
          <li style={{ ...styles.listRow, ...styles.listDivider }}>
            <span style={stepIcon} aria-hidden="true">
              <img src="/icon-192.png" alt="" width={24} height={24} style={{ borderRadius: 6 }} />
            </span>
            <span style={{ fontSize: 15, color: "var(--vh2o-text)" }}>
              <strong>3.</strong> Open <strong>Variety H2O</strong> from your Home Screen and sign in there.
            </span>
          </li>
        </ol>
      )}

      {showSteps && (
        <p id="vh2o-login-install-help" style={{ ...styles.pageSubtitle, fontSize: 13, margin: "12px 0 0" }}>
          No &ldquo;Add to Home Screen&rdquo;? You may be in another app&apos;s browser: open
          varietyh2o.com in Safari instead.
        </p>
      )}

      <p style={{ marginTop: 20 }}>
        <button id="vh2o-login-install-skip-btn" type="button" onClick={onSkip} style={styles.linkBtn}>
          Continue in the browser
        </button>
      </p>
    </section>
  );
}
