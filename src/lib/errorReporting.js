// Error reporting (ROADMAP item J): uncaught errors from the website and the Android app go to
// Sentry's free tier. Reports must never carry a customer's name or email, so:
//   - nothing identifies the person (no user, no IP, no cookies or headers, no session replay);
//   - console messages aren't recorded (they can hold whatever the app logged);
//   - every string left in a report is scrubbed of email addresses and URL query strings
//     (Supabase filters like ?email=eq... live there).
// It's off unless this is a production build with VITE_SENTRY_DSN set, so local dev, tests, and
// builds without the key send nothing, and never even download Sentry.
//
// Sentry (about 85 kB) loads after the page has finished loading, not up front, so it doesn't
// slow the first screen. Errors before then are queued and sent once it's ready.

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_QUERY = /(https?:\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/g;

export function scrubString(value) {
  return value.replace(EMAIL, "[email]").replace(URL_QUERY, "$1");
}

// Every string anywhere in the value, scrubbed (objects and arrays are copied, not changed).
export function scrubDeep(value, depth = 0) {
  if (typeof value === "string") return scrubString(value);
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrubDeep(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubDeep(v, depth + 1)]));
}

// A report, made safe to send: who it was about removed, every string scrubbed.
export function scrubEvent(event) {
  const { user: _user, ...rest } = event;
  const scrubbed = scrubDeep(rest);
  if (scrubbed.request) {
    const { cookies: _cookies, headers: _headers, data: _data, ...request } = scrubbed.request;
    scrubbed.request = request;
  }
  return scrubbed;
}

// Breadcrumbs (what happened just before the error), minus console output, scrubbed.
export function scrubBreadcrumb(breadcrumb) {
  if (breadcrumb.category === "console") return null;
  return scrubDeep(breadcrumb);
}

// Which build is reporting: the Android app, a Netlify deploy preview, or the live site.
export function environmentFor(hostname, platform) {
  if (platform === "android") return "android";
  if (hostname === "varietyh2o.com" || hostname === "www.varietyh2o.com") return "production";
  if (hostname.includes("deploy-preview")) return "preview";
  return "other";
}

// Errors caught before Sentry has loaded: [error, hint] pairs, sent once it's ready. Capped, so a
// crash loop can't grow it without limit.
const MAX_QUEUED = 10;
let queue = [];
let sentry = null;
let enabledNow = false;
let removeEarlyListeners = () => {};

function enqueue(error, hint) {
  if (queue.length < MAX_QUEUED) queue.push([error, hint]);
}

// Reports an error: right away once Sentry has loaded, queued before then, ignored when error
// reporting is off. The error boundary calls this for render crashes.
export function reportError(error, hint) {
  if (sentry) sentry.captureException(error, hint);
  else if (enabledNow) enqueue(error, hint);
}

// Runs `load` once the page has finished loading and the browser is idle.
function afterPageLoad(load) {
  const whenIdle = () => (window.requestIdleCallback ? window.requestIdleCallback(load, { timeout: 4000 }) : setTimeout(load, 1));
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

let ready = Promise.resolve(false);

// Resolves to true once Sentry is running (false if it's off or failed to load).
export function whenErrorReportingReady() {
  return ready;
}

// Turns error reporting on (production builds with a DSN only) and returns whether it's on. The
// Sentry module loads later, through `schedule`.

export function initErrorReporting({
  dsn = import.meta.env.VITE_SENTRY_DSN,
  enabled = import.meta.env.PROD,
  platform = "web",
  release,
  schedule = afterPageLoad,
  loadSentry = () => import("./sentry.js"),
} = {}) {
  if (!dsn || !enabled) return false;
  enabledNow = true;

  // Until Sentry's own handlers are installed, catch uncaught errors and rejections ourselves.
  const onError = (event) => enqueue(event.error ?? new Error(String(event.message)));
  const onRejection = (event) => enqueue(event.reason instanceof Error ? event.reason : new Error(String(event.reason)));
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  removeEarlyListeners = () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };

  ready = new Promise((resolve) => {
    schedule(async () => {
      try {
        const Sentry = await loadSentry();
        Sentry.init({
          dsn,
          release,
          environment: environmentFor(window.location.hostname, platform),
          // Sentry 10 reads sendDefaultPii; Sentry 11 dropped it for dataCollection, which collects
          // user info (so the visitor's IP), cookies, headers, and bodies when left unset. Each
          // version ignores the other's option, so both stay until Sentry 10 is gone; then delete
          // sendDefaultPii.
          sendDefaultPii: false,
          dataCollection: {
            userInfo: false,
            cookies: false,
            httpHeaders: { request: false, response: false },
            httpBodies: [],
            urlQueryParams: false,
            genAI: { inputs: false, outputs: false },
            databaseQueryData: false,
            queues: false,
            graphQL: { document: false, variables: false },
          },
          // Sentry 11 records console output through its Console integration, not breadcrumbs;
          // leave it out. (scrubBreadcrumb still drops console breadcrumbs, for Sentry 10.)
          integrations: (defaults) => defaults.filter((integration) => integration.name !== "Console"),
          // Errors only: no performance tracing or session replay (privacy, and the free tier's
          // limits).
          tracesSampleRate: 0,
          beforeSend: scrubEvent,
          beforeBreadcrumb: scrubBreadcrumb,
        });
        Sentry.setTag("platform", platform);
        removeEarlyListeners();
        sentry = Sentry;
        const pending = queue;
        queue = [];
        pending.forEach(([error, hint]) => Sentry.captureException(error, hint));
        resolve(true);
      } catch (err) {
        // Offline or blocked: the app carries on without error reporting.
        console.warn("Error reporting didn't load:", err);
        resolve(false);
      }
    });
  });
  return true;
}

// For tests: back to "off", with nothing queued.
export function resetErrorReporting() {
  removeEarlyListeners();
  removeEarlyListeners = () => {};
  queue = [];
  sentry = null;
  enabledNow = false;
  ready = Promise.resolve(false);
}
