import { lazy } from "react";

// A screen that loads its code when first opened (React.lazy), safe across deploys.
//
// When a deploy has replaced the screen's file while the page was open, main.jsx's
// `vite:preloadError` handler reloads the page and calls preventDefault(), and Vite then resolves
// the failed import with undefined instead of throwing. Plain lazy() crashes on that before the
// reload lands (Sentry VARIETY-H2O-3); here the screen keeps waiting, its Suspense fallback
// showing, until the reload replaces the page. When the handler doesn't reload (its loop guard,
// or storage blocked), the import fails as usual and the crash screen offers Reload.
const RELOADING = new Promise(() => {});

export function lazyScreen(load, exportName = "default") {
  return lazy(() =>
    load().then((module) => (module === undefined ? RELOADING : { default: module[exportName] })),
  );
}
