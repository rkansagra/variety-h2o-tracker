import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

const sentry = vi.hoisted(() => ({ init: vi.fn(), setTag: vi.fn(), captureException: vi.fn() }));
vi.mock("@sentry/react", async (importOriginal) => ({
  ...(await importOriginal()), init: sentry.init, setTag: sentry.setTag, captureException: sentry.captureException,
}));

const {
  scrubString, scrubEvent, scrubBreadcrumb, environmentFor, initErrorReporting, reportError,
  resetErrorReporting, whenErrorReportingReady,
} = await import("./lib/errorReporting.js");
const ErrorBoundary = (await import("./components/ErrorBoundary.jsx")).default;
const CrashScreen = (await import("./components/CrashScreen.jsx")).default;
const DSN = "https://key@o1.ingest.sentry.io/1";

describe("error report scrubbing", () => {
  it("removes email addresses and URL query strings", () => {
    expect(scrubString("No account for maria.delgado@example.com")).toBe("No account for [email]");
    expect(scrubString("GET https://x.supabase.co/rest/v1/profiles?email=eq.a@b.com&select=* failed"))
      .toBe("GET https://x.supabase.co/rest/v1/profiles failed");
    expect(scrubString("https://varietyh2o.com/menu/water#top")).toBe("https://varietyh2o.com/menu/water");
  });

  it("drops who it was about and the request's cookies, headers, and body", () => {
    const event = scrubEvent({
      message: "Failed for jane@example.com",
      user: { id: "u-1", email: "jane@example.com", ip_address: "1.2.3.4" },
      request: { url: "https://varietyh2o.com/login?next=/", cookies: { a: "b" }, headers: { Authorization: "Bearer x" }, data: { email: "jane@example.com" } },
      exception: { values: [{ type: "Error", value: "Customer jane@example.com not found" }] },
      extra: { nested: [{ note: "call jane@example.com" }] },
    });
    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: "https://varietyh2o.com/login" });
    expect(event.message).toBe("Failed for [email]");
    expect(event.exception.values[0].value).toBe("Customer [email] not found");
    expect(event.extra.nested[0].note).toBe("call [email]");
    expect(JSON.stringify(event)).not.toContain("jane@");
  });

  it("drops console breadcrumbs and scrubs the rest", () => {
    expect(scrubBreadcrumb({ category: "console", message: "Maria Delgado" })).toBeNull();
    expect(scrubBreadcrumb({ category: "fetch", data: { url: "https://x.supabase.co/rest/v1/profiles?legacy_id=eq.214" } }))
      .toEqual({ category: "fetch", data: { url: "https://x.supabase.co/rest/v1/profiles" } });
  });

  it("names the build that reported", () => {
    expect(environmentFor("varietyh2o.com", "web")).toBe("production");
    expect(environmentFor("deploy-preview-50--site.netlify.app", "web")).toBe("preview");
    expect(environmentFor("localhost", "android")).toBe("android");
    expect(environmentFor("localhost", "web")).toBe("other");
  });
});

describe("turning error reporting on", () => {
  // The first import of the real Sentry module takes seconds when every test file runs at once,
  // which pushed the first test past its 5 s limit. Load it once up front, with room to spare.
  beforeAll(async () => {
    await import("./lib/sentry.js");
  }, 30000);

  beforeEach(() => {
    resetErrorReporting();
    Object.values(sentry).forEach((fn) => fn.mockClear());
  });
  afterEach(() => resetErrorReporting());

  it("stays off without a DSN or outside production builds, and never loads Sentry", () => {
    const loadSentry = vi.fn();
    const schedule = vi.fn((load) => load());
    expect(initErrorReporting({ dsn: "", enabled: true, schedule, loadSentry })).toBe(false);
    expect(initErrorReporting({ dsn: DSN, enabled: false, schedule, loadSentry })).toBe(false);
    expect(schedule).not.toHaveBeenCalled();
    expect(loadSentry).not.toHaveBeenCalled();
    reportError(new Error("ignored"));
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("starts with no personal data, no tracing, and the scrubbers", async () => {
    expect(initErrorReporting({ dsn: DSN, enabled: true, platform: "android", release: "abc123", schedule: (load) => load() })).toBe(true);
    expect(await whenErrorReportingReady()).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      sendDefaultPii: false, tracesSampleRate: 0, environment: "android", release: "abc123",
      beforeSend: scrubEvent, beforeBreadcrumb: scrubBreadcrumb,
    }));
  });

  // Sentry 11 dropped sendDefaultPii for `dataCollection`, and collects user info (so the visitor's
  // IP), cookies, headers, and bodies when it's left unset. Every category has to be off here.
  it("turns off every category of Sentry 11's data collection, and console capture", async () => {
    initErrorReporting({ dsn: DSN, enabled: true, schedule: (load) => load() });
    await whenErrorReportingReady();
    const options = sentry.init.mock.calls[0][0];
    expect(options.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
    });
    const defaults = [{ name: "Console" }, { name: "Breadcrumbs" }, { name: "GlobalHandlers" }];
    expect(options.integrations(defaults).map((i) => i.name)).toEqual(["Breadcrumbs", "GlobalHandlers"]);
  });

  // Sentry loads after the page does, so it doesn't slow the first screen.
  it("loads Sentry only when scheduled, and sends errors caught before then", async () => {
    let runLoad;
    const loadSentry = vi.fn(() => import("@sentry/react"));
    initErrorReporting({ dsn: DSN, enabled: true, schedule: (load) => { runLoad = load; }, loadSentry });
    expect(loadSentry).not.toHaveBeenCalled();

    const early = new Error("early");
    reportError(early, { contexts: { react: { componentStack: "at App" } } });
    window.dispatchEvent(Object.assign(new Event("error"), { error: new Error("uncaught") }));
    expect(sentry.captureException).not.toHaveBeenCalled();

    runLoad();
    expect(await whenErrorReportingReady()).toBe(true);
    expect(sentry.captureException).toHaveBeenCalledWith(early, { contexts: { react: { componentStack: "at App" } } });
    expect(sentry.captureException).toHaveBeenCalledWith(expect.objectContaining({ message: "uncaught" }), undefined);

    reportError(new Error("later"));
    expect(sentry.captureException).toHaveBeenLastCalledWith(expect.objectContaining({ message: "later" }), undefined);
  });

  it("keeps the app running if Sentry can't load", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    initErrorReporting({ dsn: DSN, enabled: true, schedule: (load) => load(), loadSentry: () => Promise.reject(new Error("offline")) });
    expect(await whenErrorReportingReady()).toBe(false);
    console.warn.mockRestore();
  });
});

describe("crash screen", () => {
  it("replaces a crashed app with a way to reload, and reports the crash", async () => {
    resetErrorReporting();
    sentry.captureException.mockClear();
    initErrorReporting({ dsn: DSN, enabled: true, schedule: (load) => load() });
    await whenErrorReportingReady();
    const Broken = () => { throw new Error("boom"); };
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ErrorBoundary fallback={<CrashScreen />}><Broken /></ErrorBoundary>);
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(document.getElementById("vh2o-crash-reload-btn")).toBeInTheDocument();
    expect(sentry.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: "boom" }),
      expect.objectContaining({ contexts: { react: expect.objectContaining({ componentStack: expect.any(String) }) } }),
    );
    console.error.mockRestore();
    resetErrorReporting();
  });
});
