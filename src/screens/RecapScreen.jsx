import { useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ChevronLeft, Download, Share2 } from "lucide-react";
import { useUser } from "../userContext";
import { ICON_SIZE } from "../lib/ui";
import { hasEnoughVisits, MIN_RECAP_VISITS, recapCardText, recapSummary } from "../lib/recap";
import { recapAvailable, useRecapStats } from "../lib/useRecapStats";
import { styles } from "../styles";
import RecapCard from "../components/RecapCard";
import { isShareCancel, recapShareMode, shareRecapImage } from "../lib/recapImage";

// `/recap`: the signed-in customer's quarterly recap card (ROADMAP item Q), previewed before they
// choose to share it. Sharing is always their tap: the phone's share sheet (natively in the Android
// app, through the browser on phones and the iOS home-screen app), a PNG download everywhere else.
// Only in January, April, July, and October (for the quarter just ended), reached from Home's
// banner and from /history. The admin goes to /admin; anyone else outside those months goes Home.
export default function RecapScreen() {
  const { currentUser, isLoading } = useUser();
  const navigate = useNavigate();
  const isCustomer = Boolean(currentUser && currentUser.role !== "admin");
  const available = recapAvailable();
  const { period, stats, error, loading } = useRecapStats(isCustomer && available);
  const canvasRef = useRef(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const [shareMode] = useState(recapShareMode);
  const text = useMemo(() => (stats ? recapCardText(stats, period) : null), [stats, period]);

  if (isLoading) return null;
  if (currentUser?.role === "admin") return <Navigate to="/admin" replace />;
  if (!currentUser || !available) return <Navigate to="/" replace />;

  const share = async () => {
    setShareError("");
    setSharing(true);
    try {
      const made = await shareRecapImage(canvasRef.current, shareMode, {
        title: text.title, text: `${recapSummary(text)} ${text.website}`,
      });
      if (!made) setShareError("Couldn't make the image. Try a screenshot instead.");
    } catch (err) {
      // Closing the share sheet without picking an app isn't an error.
      if (!isShareCancel(err)) setShareError("Couldn't share the image. Try again, or take a screenshot.");
    } finally {
      setSharing(false);
    }
  };

  const enough = hasEnoughVisits(stats);

  return (
    <div id="vh2o-recap" style={{ display: "flex", flexDirection: "column", gap: 12, padding: "20px 16px 24px", maxWidth: 720 }}>
      <button id="vh2o-recap-back-btn" type="button" onClick={() => navigate("/")}
        style={{ ...styles.linkBtn, display: "inline-flex", alignItems: "center", gap: 4, alignSelf: "flex-start", minHeight: 44 }}>
        <ChevronLeft size={ICON_SIZE.inline + 2} aria-hidden="true" /> Home
      </button>
      <h1 id="vh2o-recap-title" style={styles.pageTitle}>{period.title}</h1>
      {loading && <p id="vh2o-recap-loading" style={{ color: "var(--vh2o-text-subtle)" }}>Loading…</p>}
      {error && (
        <p id="vh2o-recap-error" role="alert" style={{ color: "var(--vh2o-danger)" }}>
          Your recap couldn&apos;t be loaded right now. Try again later.
        </p>
      )}
      {stats && !enough && (
        <p id="vh2o-recap-not-enough" style={{ ...styles.pageSubtitle, fontSize: 15, lineHeight: "22px" }}>
          Your recap shows up after {MIN_RECAP_VISITS} visits in a quarter, and {period.label} had fewer.
          Come see us for a refill!
        </p>
      )}
      {text && enough && (
        <>
          <p style={{ ...styles.pageSubtitle, fontSize: 15, lineHeight: "22px" }}>
            Here&apos;s your quarter in water. Share it if you like: nothing on it says who you are.
          </p>
          <RecapCard id="vh2o-recap-card" text={text} canvasRef={canvasRef} />
          {shareMode !== "download" ? (
            <button id="vh2o-recap-share-btn" type="button" onClick={share} disabled={sharing}
              style={{ ...styles.loginBtn, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, maxWidth: 360 }}>
              <Share2 size={ICON_SIZE.inline + 2} aria-hidden="true" /> Share
            </button>
          ) : (
            <button id="vh2o-recap-download-btn" type="button" onClick={share} disabled={sharing}
              style={{ ...styles.loginBtn, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, maxWidth: 360 }}>
              <Download size={ICON_SIZE.inline + 2} aria-hidden="true" /> Save image
            </button>
          )}
          {shareError && <p id="vh2o-recap-share-error" role="alert" style={{ color: "var(--vh2o-danger)" }}>{shareError}</p>}
        </>
      )}
    </div>
  );
}
