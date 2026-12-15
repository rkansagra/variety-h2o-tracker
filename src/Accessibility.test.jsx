import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { createSupabaseMock } from "./test/supabaseMock.js";
import { fakeAdminServer } from "./test/fakeAdminServer.js";
import { sectionLoaded } from "./test/lazy.js";
import { axeViolations } from "./test/axe.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { MainApp } = await import("./screens/MainApp.jsx");
const { Login } = await import("./screens/Login.jsx");
const { NoAccount } = await import("./screens/NoAccount.jsx");
const { UserContext } = await import("./userContext.js");
const { MenuContext } = await import("./menuContext.js");
const { MENU_CONTEXT_FIXTURE } = await import("./test/menuFixture.js");

// Automated accessibility checks (axe-core) on the screens Lighthouse can't reach because they're
// behind sign-in (ROADMAP item P): a customer's Home and /history, the admin counter, a
// customer's details and full history, the assistant, and the sign-in screens. Any violation
// fails the test. Color contrast needs a real browser and is checked there.

const byId = (id) => document.getElementById(id);
const original = { width: window.innerWidth, height: window.innerHeight };
const setWindow = (width, height) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
};
afterEach(() => setWindow(original.width, original.height));

const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const CUSTOMER = { id: 214, profileId: "p-214", role: "user", name: "Maria Delgado", email: "maria@example.com", gallons: 186, waterType: "alkaline", memberSince: "March 2024", authUserId: "u-214" };
const ENTRIES = [
  { id: 3, userId: 214, kind: "fill", amount: -10, previousBalance: 196, newBalance: 186, note: "Two 5-gallon jugs", timestamp: hoursAgo(1) },
  { id: 2, userId: 214, kind: "correction", amount: 5, previousBalance: 191, newBalance: 196, note: "Undone at the counter", timestamp: hoursAgo(30) },
  { id: 1, userId: 214, kind: "purchase", amount: 100, previousBalance: 91, newBalance: 191, note: "", timestamp: hoursAgo(80) },
];
const ADMIN = { id: 1, role: "admin", name: "Store Owner", email: "owner@example.com", gallons: 0, authUserId: "a-1" };
const now = new Date().toISOString();
const ADMIN_CUSTOMERS = [
  { id: 1042, profileId: "p-1042", name: "Alex Rivera", email: "alex@example.com", gallons: 342, hasLogin: true, waterType: "alkaline", memberSince: "January 2024", lastTransactionAt: now, anonymizedAt: null },
  { id: 1051, profileId: "p-1051", name: "Dana Brooks", email: null, gallons: 75, hasLogin: false, waterType: null, memberSince: null, lastTransactionAt: null, anonymizedAt: null },
];
const HISTORY = [
  { id: 9, amount: -5, previousBalance: 347, newBalance: 342, note: "", timestamp: hoursAgo(2), displayTime: "today", type: "debit", kind: "fill", correctsTransactionId: null },
  { id: 8, amount: 100, previousBalance: 247, newBalance: 347, note: "Paid cash", timestamp: hoursAgo(50), displayTime: "Monday", type: "credit", kind: "purchase", correctsTransactionId: null },
];

// The menu as MenuProvider shares it, plus the admin's edit actions the menu editor calls.
const MENU_EDITOR_CONTEXT = {
  ...MENU_CONTEXT_FIXTURE,
  reloadMenu: vi.fn(async () => {}),
  addMenuItem: vi.fn(async () => ({ ok: true })),
  saveMenuItem: vi.fn(async () => ({ ok: true })),
  deleteMenuItem: vi.fn(async () => ({ ok: true })),
  saveCategorySizes: vi.fn(async () => ({ ok: true })),
  saveStoreInfo: vi.fn(async () => ({ ok: true })),
  fetchMenuChanges: vi.fn(async () => ({ ok: true, changes: [] })),
};

function renderApp(path, { currentUser, ...overrides } = {}) {
  const context = {
    currentUser, isLoading: false, notifications: [], historyUnavailable: false, logout: vi.fn(),
    fetchMyHistory: vi.fn(async () => ({ ok: true, entries: ENTRIES, hasMore: true })),
    fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: HISTORY })),
    adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 337, transactionId: 77 })),
    correctTransaction: vi.fn(async () => ({ ok: true })),
    updateWaterType: vi.fn(async () => ({ ok: true })), setCustomerEmail: vi.fn(async () => ({ ok: true })),
    anonymizeCustomer: vi.fn(async () => ({ ok: true })), addCustomer: vi.fn(async () => ({ ok: true, customerId: 1099 })),
    askAssistant: vi.fn(async () => ({ ok: true, answer: "75 gallons are outstanding.", toolCalls: [{ name: "balance_summary", args: {}, rowCount: 1 }] })),
    biometricAvailable: false, biometryType: 0, biometricLockEnabled: false, isBiometricLocked: false,
    enableBiometricLock: vi.fn(), disableBiometricLock: vi.fn(),
    ...fakeAdminServer(ADMIN_CUSTOMERS),
    ...overrides,
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <UserContext.Provider value={context}>
        <MenuContext.Provider value={MENU_EDITOR_CONTEXT}>
          <MainApp />
        </MenuContext.Provider>
      </UserContext.Provider>
    </MemoryRouter>,
  );
  return context;
}

describe("Accessibility (axe) behind sign-in", () => {
  beforeEach(() => setWindow(1440, 900));

  it("a customer's Home, grouped by day with notes", async () => {
    renderApp("/", { currentUser: CUSTOMER, notifications: ENTRIES });
    expect(byId("vh2o-tracker-notification-note-3")).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it("a customer's Home on a phone", async () => {
    setWindow(390, 844);
    renderApp("/", { currentUser: CUSTOMER, notifications: ENTRIES });
    expect(await axeViolations()).toEqual([]);
  });

  it("/history with older entries to load", async () => {
    renderApp("/history", { currentUser: CUSTOMER });
    await sectionLoaded("vh2o-history-load-more-btn");
    expect(await axeViolations()).toEqual([]);
  });

  describe("the quarterly recap (ROADMAP item Q)", () => {
    const RECAP_STATS = {
      gallonsFilled: 142, visits: 12, bottlesAvoided: 1075, favoriteWeekday: "Saturday",
      firstVisit: "2026-10-03", lastVisit: "2026-12-02", customerSince: "2024-03-14",
    };
    const fetchMyRecapStats = () => vi.fn(async () => ({ ok: true, stats: RECAP_STATS }));
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-01-05T19:00:00Z"));
      // jsdom has no canvas; the card is checked as an image with a text alternative.
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("Home's recap banner", async () => {
      setWindow(390, 844);
      renderApp("/", { currentUser: CUSTOMER, notifications: ENTRIES, fetchMyRecapStats: fetchMyRecapStats() });
      await sectionLoaded("vh2o-tracker-recap-banner");
      expect(await axeViolations()).toEqual([]);
    });

    it("/recap, ready to save", async () => {
      setWindow(390, 844);
      renderApp("/recap", { currentUser: CUSTOMER, fetchMyRecapStats: fetchMyRecapStats() });
      await sectionLoaded("vh2o-recap-download-btn");
      expect(await axeViolations()).toEqual([]);
    });
  });

  it("the admin counter, after a fill, with the Undo bar", async () => {
    const user = userEvent.setup();
    renderApp("/admin", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-user-search-input");
    await user.type(byId("vh2o-admin-user-search-input"), "alex");
    await sectionLoaded("vh2o-admin-customer-row-1042");
    await user.click(byId("vh2o-admin-customer-row-1042"));
    await sectionLoaded("vh2o-admin-user-card-1042");
    await user.click(byId("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(byId("vh2o-admin-user-debit-btn-1042"));
    await sectionLoaded("vh2o-admin-user-undo-bar-1042");
    expect(await axeViolations()).toEqual([]);
  });

  it("a customer's details, with the email form and the delete confirmation open", async () => {
    const user = userEvent.setup();
    renderApp("/admin/customers/1051", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-user-card-1051");
    await user.click(byId("vh2o-admin-user-details-toggle-1051"));
    await user.click(byId("vh2o-admin-user-delete-data-btn-1051"));
    expect(byId("vh2o-admin-user-email-input-1051")).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it("the full-history sheet, with a correction form open", async () => {
    const user = userEvent.setup();
    renderApp("/admin/customers/1042", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-user-card-1042");
    await user.click(byId("vh2o-admin-user-details-toggle-1042"));
    await user.click(byId("vh2o-admin-user-history-btn-1042"));
    await sectionLoaded("vh2o-admin-history-row-9");
    await user.click(byId("vh2o-admin-history-correct-btn-9"));
    expect(await axeViolations()).toEqual([]);
  });

  it("Add customer, open", async () => {
    const user = userEvent.setup();
    renderApp("/admin", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-add-customer-btn");
    await user.click(byId("vh2o-admin-add-customer-btn"));
    expect(await axeViolations()).toEqual([]);
  });

  it("the assistant, with an answer", async () => {
    const user = userEvent.setup();
    renderApp("/admin/assistant", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-assistant-input");
    await user.click(byId("vh2o-admin-assistant-example-0"));
    await sectionLoaded("vh2o-admin-assistant-answer-0");
    expect(await axeViolations()).toEqual([]);
  });

  it("the menu editor", async () => {
    renderApp("/admin/menu", { currentUser: ADMIN });
    await sectionLoaded("vh2o-admin-subnav-menu");
    await waitFor(() => expect(byId("vh2o-section-loading")).toBeNull());
    expect(await axeViolations()).toEqual([]);
  });
});

describe("Accessibility (axe) of the sign-in screens", () => {
  const authContext = {
    login: vi.fn(), loginWithGoogle: vi.fn(), sendSignInCode: vi.fn(async () => true), verifySignInCode: vi.fn(),
    isPasswordRecovery: false, requestPasswordReset: vi.fn(), completePasswordReset: vi.fn(),
    unlinkedAuthEmail: "someone@example.com", refreshLink: vi.fn(), logout: vi.fn(), currentUser: null, isLoading: false,
  };
  const renderAuth = (element, path) => render(
    <MemoryRouter initialEntries={[path]}>
      <UserContext.Provider value={authContext}>
        <Routes><Route path={path} element={element} /></Routes>
      </UserContext.Provider>
    </MemoryRouter>,
  );

  it("sign-in", async () => {
    renderAuth(<Login />, "/login");
    expect(await axeViolations()).toEqual([]);
  });

  it("sign-in on an iPhone: add to Home Screen first, steps shown", async () => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: false });
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
    try {
      const user = userEvent.setup();
      renderAuth(<Login />, "/login");
      await user.click(byId("vh2o-login-install-show-steps-btn"));
      expect(await axeViolations()).toEqual([]);
    } finally {
      delete navigator.standalone;
      delete navigator.maxTouchPoints;
    }
  });

  it("sign-in, waiting for the emailed code", async () => {
    const user = userEvent.setup();
    renderAuth(<Login />, "/login");
    const email = document.querySelector('input[type="email"]');
    await user.type(email, "maria@example.com");
    await user.click(byId("vh2o-login-send-code-btn") || document.querySelector('button[type="submit"]'));
    expect(await axeViolations()).toEqual([]);
  });

  it("no account found", async () => {
    renderAuth(<NoAccount />, "/no-account");
    expect(await axeViolations()).toEqual([]);
  });
});
