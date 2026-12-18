import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { createSupabaseMock } from "./test/supabaseMock.js";
import { fakeAdminServer } from "./test/fakeAdminServer.js";
import { dayLabel, groupByDay, storeDayKey, storeTime } from "./lib/history.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { MainApp } = await import("./screens/MainApp.jsx");
const { UserContext } = await import("./userContext.js");

// Customer history grouped by day, with staff notes (ROADMAP item H).

describe("groupByDay (store-local days)", () => {
  // Tucson is UTC-7 all year (no daylight saving).
  const NOW = new Date("2026-11-26T19:00:00Z"); // Nov 26, noon in Tucson

  it("uses the Tucson day, so a late-evening entry stays on its own day", () => {
    // 9:30 PM on Nov 25 in Tucson is already Nov 26 in UTC.
    expect(storeDayKey("2026-11-26T04:30:00Z")).toBe("2026-11-25");
    expect(storeTime("2026-11-26T04:30:00Z")).toBe("9:30 PM");
  });

  it("labels today, yesterday, older days, and other years", () => {
    expect(dayLabel("2026-11-26", NOW)).toBe("Today");
    expect(dayLabel("2026-11-25", NOW)).toBe("Yesterday");
    expect(dayLabel("2026-11-20", NOW)).toBe("Fri, Nov 20");
    expect(dayLabel("2025-12-31", NOW)).toBe("Wed, Dec 31, 2025");
  });

  it("groups newest-first entries by day, keeping their order", () => {
    const entries = [
      { id: 4, timestamp: "2026-11-26T18:00:00Z" },
      { id: 3, timestamp: "2026-11-26T16:00:00Z" },
      { id: 2, timestamp: "2026-11-26T04:30:00Z" },
      { id: 1, timestamp: "2026-11-20T17:00:00Z" },
    ];
    const groups = groupByDay(entries, NOW);
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.id)])).toEqual([
      ["Today", [4, 3]],
      ["Yesterday", [2]],
      ["Fri, Nov 20", [1]],
    ]);
  });
});

const ME = { id: 1042, profileId: "p-1042", role: "user", name: "Alex Rivera", email: "alex@example.com", gallons: 342, authUserId: "u1", memberSince: "March 2024" };
const ADMIN = { id: 1, role: "admin", name: "Store Owner", email: "owner@example.com", gallons: 0, authUserId: "a1" };
const hoursAgo = (h) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();
const entry = (id, overrides) => ({
  id, userId: 1042, amount: -5, previousBalance: 347, newBalance: 342, note: "", kind: "fill", timestamp: hoursAgo(0), ...overrides,
});

let currentPath = "";
function PathProbe() {
  currentPath = useLocation().pathname;
  return null;
}

function renderAt(path, { currentUser = ME, ...overrides } = {}) {
  const context = {
    currentUser, isLoading: false, notifications: [], historyUnavailable: false,
    fetchMyHistory: vi.fn(async () => ({ ok: true, entries: [], hasMore: false })),
    logout: vi.fn(), adjustGallons: vi.fn(), fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: [] })),
    biometricAvailable: false, biometryType: 0, biometricLockEnabled: false, isBiometricLocked: false,
    enableBiometricLock: vi.fn(), disableBiometricLock: vi.fn(),
    ...fakeAdminServer([]),
    ...overrides,
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <UserContext.Provider value={context}>
        <PathProbe />
        <MainApp />
      </UserContext.Provider>
    </MemoryRouter>
  );
  return context;
}

describe("Home: recent activity by day", () => {
  it("groups entries under day headings, shows every staff note, and links to the full history", async () => {
    const user = userEvent.setup();
    renderAt("/", {
      notifications: [
        entry(3, { note: "Two 5-gallon jugs", timestamp: hoursAgo(0) }),
        entry(2, { kind: "purchase", amount: 100, newBalance: 347, note: "Paid cash", timestamp: hoursAgo(48) }),
      ],
    });

    const days = document.querySelectorAll('[id^="vh2o-tracker-notification-day-"]');
    expect(days).toHaveLength(2);
    expect(days[0]).toHaveTextContent("Today");
    expect(days[0]).toContainElement(document.getElementById("vh2o-tracker-notification-card-3"));
    // Notes show on fills and purchases now, not only on corrections.
    expect(document.getElementById("vh2o-tracker-notification-note-3")).toHaveTextContent("Two 5-gallon jugs");
    expect(document.getElementById("vh2o-tracker-notification-note-2")).toHaveTextContent("Paid cash");

    await user.click(document.getElementById("vh2o-tracker-history-see-all"));
    expect(currentPath).toBe("/history");
  });

  it("offers no link when there's no activity yet", () => {
    renderAt("/");
    expect(document.getElementById("vh2o-tracker-history-empty")).toBeInTheDocument();
    expect(document.getElementById("vh2o-tracker-history-see-all")).toBeNull();
  });
});

describe("/history: the customer's whole ledger", () => {
  it("loads a page, then older pages from the last entry shown", async () => {
    const user = userEvent.setup();
    const fetchMyHistory = vi.fn()
      .mockResolvedValueOnce({ ok: true, entries: [entry(60, { note: "Refill" }), entry(59, { timestamp: hoursAgo(30) })], hasMore: true })
      .mockResolvedValueOnce({ ok: true, entries: [entry(12, { timestamp: hoursAgo(24 * 40) })], hasMore: false });
    renderAt("/history", { fetchMyHistory });

    await waitFor(() => expect(document.getElementById("vh2o-history-entry-card-60")).toBeInTheDocument());
    expect(fetchMyHistory).toHaveBeenCalledWith({ accountId: null });
    expect(document.getElementById("vh2o-history-entry-note-60")).toHaveTextContent("Refill");
    expect(document.querySelectorAll('[id^="vh2o-history-entry-day-"]')).toHaveLength(2);
    // The Home tab stays highlighted here.
    expect(document.getElementById("vh2o-top-nav-tracker") || document.getElementById("vh2o-bottom-nav-tracker"))
      .toHaveAttribute("aria-current", "page");

    await user.click(document.getElementById("vh2o-history-load-more-btn"));

    expect(fetchMyHistory).toHaveBeenLastCalledWith({ before: 59, accountId: null });
    await waitFor(() => expect(document.getElementById("vh2o-history-entry-card-12")).toBeInTheDocument());
    expect(document.getElementById("vh2o-history-load-more-btn")).toBeNull();
  });

  it("says so when there's no activity yet", async () => {
    renderAt("/history");
    await waitFor(() => expect(document.getElementById("vh2o-history-empty")).toBeInTheDocument());
  });

  it("shows the error when the history can't load", async () => {
    renderAt("/history", { fetchMyHistory: vi.fn(async () => ({ ok: false, message: "Network down" })) });
    await waitFor(() => expect(document.getElementById("vh2o-history-error")).toHaveTextContent("Network down"));
  });

  it("goes back Home", async () => {
    const user = userEvent.setup();
    renderAt("/history");
    await user.click(document.getElementById("vh2o-history-back-btn"));
    expect(currentPath).toBe("/");
  });

  it("sends the admin to /admin", () => {
    const admin = renderAt("/history", { currentUser: ADMIN });
    expect(currentPath).toBe("/admin");
    expect(admin.fetchMyHistory).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor out of /history", () => {
    const context = renderAt("/history", { currentUser: null });
    expect(currentPath).not.toBe("/history");
    expect(context.fetchMyHistory).not.toHaveBeenCalled();
  });
});

describe("Linked accounts (one customer, several numbers)", () => {
  const SAM = {
    ...ME, id: 2101, profileId: "p-2101", name: "Sam Ortega", gallons: 10, waterType: "alkaline",
    accounts: [
      { id: 2101, profileId: "p-2101", gallons: 10, waterType: "alkaline" },
      { id: 2102, profileId: "p-2102", gallons: 20, waterType: "remineralized" },
      { id: 2103, profileId: "p-2103", gallons: 30, waterType: "purified" },
    ],
  };

  it("Home shows a balance card per account and labels each entry with its account", async () => {
    const user = userEvent.setup();
    renderAt("/", {
      currentUser: SAM,
      notifications: [entry(5, { userId: 2103 }), entry(4, { userId: 2101 })],
    });
    expect(document.getElementById("vh2o-tracker-points-pill")).toBeNull();
    expect(document.getElementById("vh2o-tracker-account-gallons-2102")).toHaveTextContent("20");
    expect(document.getElementById("vh2o-tracker-account-card-2103")).toHaveTextContent("Purified Water · #2103");
    expect(document.getElementById("vh2o-tracker-notification-account-5")).toHaveTextContent("#2103 · Purified");

    await user.click(document.getElementById("vh2o-tracker-account-history-btn-2103"));
    expect(currentPath).toBe("/history");
  });

  it("/history shows one account from the link, and all of them from the All button", async () => {
    const user = userEvent.setup();
    const fetchMyHistory = vi.fn(async () => ({ ok: true, entries: [entry(5, { userId: 2103 })], hasMore: false }));
    renderAt("/history?account=2103", { currentUser: SAM, fetchMyHistory });

    await waitFor(() => expect(document.getElementById("vh2o-history-entry-card-5")).toBeInTheDocument());
    expect(fetchMyHistory).toHaveBeenCalledWith({ accountId: 2103 });
    expect(document.getElementById("vh2o-history-account-2103")).toHaveAttribute("aria-pressed", "true");
    // One account at a time needs no label on each entry.
    expect(document.getElementById("vh2o-history-entry-account-5")).toBeNull();

    await user.click(document.getElementById("vh2o-history-account-all"));
    await waitFor(() => expect(fetchMyHistory).toHaveBeenLastCalledWith({ accountId: null }));
    await waitFor(() => expect(document.getElementById("vh2o-history-entry-account-5")).toHaveTextContent("#2103 · Purified"));
  });

  it("a single-account customer sees no account buttons", async () => {
    renderAt("/history");
    await waitFor(() => expect(document.getElementById("vh2o-history-empty")).toBeInTheDocument());
    expect(document.getElementById("vh2o-history-accounts")).toBeNull();
  });
});

describe("Settings: asking staff to fix your name", () => {
  it("sends the right name to staff, then shows it as pending with a way to cancel", async () => {
    const user = userEvent.setup();
    const requestNameChange = vi.fn(async () => ({ ok: true, requestedName: "Alex Rivers" }));
    renderAt("/settings", { requestNameChange });

    expect(await screen.findByText("Your name")).toBeInTheDocument();
    expect(document.getElementById("vh2o-settings-name-current")).toHaveTextContent("Alex Rivera");
    expect(document.getElementById("vh2o-settings-name-submit-btn")).toBeDisabled();
    await user.type(document.getElementById("vh2o-settings-name-input"), "Alex Rivers");
    await user.click(document.getElementById("vh2o-settings-name-submit-btn"));
    expect(requestNameChange).toHaveBeenCalledWith("Alex Rivers");
  });

  it("shows a pending request and cancels it", async () => {
    const user = userEvent.setup();
    const requestNameChange = vi.fn(async () => ({ ok: true, requestedName: null }));
    renderAt("/settings", { currentUser: { ...ME, requestedName: "Alex Rivers" }, requestNameChange });
    expect(await screen.findByText("Your name")).toBeInTheDocument();

    expect(document.getElementById("vh2o-settings-name-pending")).toHaveTextContent("Alex Rivers");
    expect(document.getElementById("vh2o-settings-name-form")).toBeNull();
    await user.click(document.getElementById("vh2o-settings-name-cancel-btn"));
    expect(requestNameChange).toHaveBeenCalledWith("");
  });

  it("shows the database's refusal", async () => {
    const user = userEvent.setup();
    renderAt("/settings", { requestNameChange: vi.fn(async () => ({ ok: false, message: "That's already your name" })) });
    expect(await screen.findByText("Your name")).toBeInTheDocument();
    await user.type(document.getElementById("vh2o-settings-name-input"), "Alex Rivera");
    await user.click(document.getElementById("vh2o-settings-name-submit-btn"));
    expect(await screen.findByText("That's already your name")).toBeInTheDocument();
  });

  it("the admin's Settings has no name section", async () => {
    renderAt("/settings", { currentUser: ADMIN });
    await waitFor(() => expect(document.getElementById("vh2o-settings-logout-btn")).toBeInTheDocument());
    expect(document.getElementById("vh2o-settings-name")).toBeNull();
  });
});
