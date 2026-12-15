// Whether to offer "Add to Home Screen" before sign-in (iPhone and iPad only). iOS has no install
// prompt a page can trigger, so the app can only explain the steps; and an installed web app keeps
// its own storage, apart from Safari's, so signing in first in Safari means signing in again in
// the app. Hence: install first, then sign in once, inside the app.
//
// Detected by feature, not by user agent: `navigator.standalone` exists only in iOS and iPadOS
// browsers (true once opened from the Home Screen), and a touch screen rules out a Mac, where
// newer Safari versions may define it too. The Android app (Capacitor) never shows it.
//
// Returns "installable" (iOS, in the browser), "installed" (iOS, opened from the Home Screen),
// or "unsupported" (anything else).
export function iosInstallState({ nav = globalThis.navigator, win = globalThis.window, isNative = false } = {}) {
  if (isNative || !nav || typeof nav.standalone !== "boolean" || !(nav.maxTouchPoints > 1)) {
    return "unsupported";
  }
  const standaloneDisplay = Boolean(win?.matchMedia?.("(display-mode: standalone)")?.matches);
  return nav.standalone || standaloneDisplay ? "installed" : "installable";
}
