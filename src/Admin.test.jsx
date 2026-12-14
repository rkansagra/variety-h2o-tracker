import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { createSupabaseMock } from "./test/supabaseMock.js";
import { fakeAdminServer } from "./test/fakeAdminServer.js";
import { sectionLoaded } from "./test/lazy.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { MainApp } = await import("./screens/MainApp.jsx");
const { UserContext } = await import("./userContext.js");

const now = new Date().toISOString();
// Customers in the shape the admin panel gets from the server (mapCustomerRow()).
const customer = (overrides) => ({
  gallons: 0,
  email: null,
  hasLogin: false,
  lastTransactionAt: null,
  anonymizedAt: null,
  waterType: null,
  memberSince: "1/1/2025",
  ...overrides,
  profileId: overrides.profileId ?? `p-${overrides.id}`,
});
const ADMIN = { id: 1, role: "admin", name: "Store Admin", email: "admin@example.com", gallons: 0, authUserId: "a-1" };
// Active = a transaction (visit) in the last 60 days.
const CUSTOMERS = [
  customer({ id: 1042, name: "Alex Rivera", email: "alex@example.com", gallons: 342, hasLogin: true, waterType: "remineralized", lastTransactionAt: now }),
  customer({ id: 1051, name: "Dana Brooks", gallons: 75, lastTransactionAt: now }),
  customer({ id: 1066, name: "Marcus Lee", email: "marcus@example.com", hasLogin: true }),
  customer({ id: 1088, name: "jordan kim", email: "jkim@example.com", hasLogin: true, lastTransactionAt: now }),
];

// The list appears after a short pause and a (fake) server round trip.
const findById = (id) => waitFor(() => {
  const el = document.getElementById(id);
  expect(el).toBeInTheDocument();
  return el;
});

const originalWindow = { width: window.innerWidth, height: window.innerHeight };
const setWindow = (width, height) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
};
afterEach(() => setWindow(originalWindow.width, originalWindow.height));

// MainApp with a fake signed-in admin context; override any context value per test.
function renderAdmin({ customers = CUSTOMERS, ...overrides } = {}) {
  const context = {
    currentUser: ADMIN,
    ...fakeAdminServer(customers),
    notifications: [],
    isLoading: false,
    logout: vi.fn(),
    adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 0, transactionId: 1 })),
    correctTransaction: vi.fn(async () => ({ ok: true })),
    fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: [] })),
    updateWaterType: vi.fn(async () => ({ ok: true })),
    setCustomerEmail: vi.fn(async () => ({ ok: true, welcomeEmailSent: true })),
    anonymizeCustomer: vi.fn(async () => ({ ok: true })),
    addCustomer: vi.fn(async () => ({ ok: true, customerId: 1099, welcomeEmailSent: true })),
    biometricAvailable: false,
    biometryType: 0,
    biometricLockEnabled: false,
    isBiometricLocked: false,
    enableBiometricLock: vi.fn(),
    disableBiometricLock: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter>
      <UserContext.Provider value={context}>
        <MainApp />
      </UserContext.Provider>
    </MemoryRouter>
  );
  return context;
}

// MainApp opens on the Menu tab; the admin customer view lives under Home.
async function openHome(user) {
  const tab = document.getElementById("vh2o-top-nav-tracker") || document.getElementById("vh2o-bottom-nav-tracker");
  await user.click(tab);
  await sectionLoaded("vh2o-admin-manage-users");
}

describe("Admin customers view", () => {

  it("opens Home on the customer panel, without a customer's profile card or tier badge", async () => {
    setWindow(390, 844);
    const user = userEvent.setup();
    renderAdmin();
    await openHome(user);

    expect(document.getElementById("vh2o-admin-manage-users")).toBeInTheDocument();
    expect(document.getElementById("vh2o-tracker-profile")).toBeNull();
    expect(document.getElementById("vh2o-tracker-tier-badge")).toBeNull();
  });

  it("lists no one until 3+ characters are typed", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    const context = renderAdmin();
    await openHome(user);

    expect(document.getElementById("vh2o-admin-user-search-hint")).toBeInTheDocument();
    expect(document.querySelector('[id^="vh2o-admin-customer-row-"]')).toBeNull();

    await user.type(document.getElementById("vh2o-admin-user-search-input"), "ri");
    expect(document.querySelector('[id^="vh2o-admin-customer-row-"]')).toBeNull();

    await user.type(document.getElementById("vh2o-admin-user-search-input"), "v");
    expect(document.getElementById("vh2o-admin-user-search-hint")).not.toBeInTheDocument();
    await findById("vh2o-admin-customer-row-1042");
    expect(document.getElementById("vh2o-admin-customer-count")).toHaveTextContent("1 of 4");
    // Short queries never reach the server; the search itself happens there.
    expect(context.searchCustomers).not.toHaveBeenCalledWith(expect.objectContaining({ query: "ri" }));
    expect(context.searchCustomers).toHaveBeenLastCalledWith({ query: "riv", filter: "all", sort: "name" });
  });

  it("shows details for the selected customer beside the list (desktop)", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderAdmin();
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "alex");

    expect(document.getElementById("vh2o-admin-customer-detail-empty")).toBeInTheDocument();

    await user.click(await findById("vh2o-admin-customer-row-1042"));

    const card = await findById("vh2o-admin-user-card-1042");
    expect(within(card).getByText("Alex Rivera")).toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-customer-row-1042")).toHaveAttribute("aria-current", "true");
    // Side by side: the list is still there next to the details.
    expect(document.getElementById("vh2o-admin-customer-list")).toBeInTheDocument();
  });

  it("narrows search results with the status filters", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderAdmin();
    await openHome(user);
    // Matches Alex, Marcus, and Jordan (all have example.com emails).
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "example.com");
    expect(await findById("vh2o-admin-customer-count")).toHaveTextContent("3 of 4");

    await user.click(document.getElementById("vh2o-admin-filter-inactive"));

    await waitFor(() => expect(document.getElementById("vh2o-admin-customer-count")).toHaveTextContent("1 of 4"));
    expect(document.getElementById("vh2o-admin-customer-row-1066")).toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-customer-row-1042")).not.toBeInTheDocument();
  });

  it("on a phone, opens details as their own view with a way back to the list", async () => {
    setWindow(390, 844);
    const user = userEvent.setup();
    renderAdmin();
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "brooks");

    await user.click(await findById("vh2o-admin-customer-row-1051"));

    await findById("vh2o-admin-user-card-1051");
    expect(document.getElementById("vh2o-admin-customer-list")).not.toBeInTheDocument();

    await user.click(document.getElementById("vh2o-admin-back-btn"));

    await findById("vh2o-admin-customer-list");
    expect(document.getElementById("vh2o-admin-user-card-1051")).not.toBeInTheDocument();
  });

  it("shows the server's error instead of results when a search fails", async () => {
    const user = userEvent.setup();
    renderAdmin({ searchCustomers: vi.fn(async () => ({ ok: false, message: "Only admins can search customers" })) });
    await openHome(user);

    await user.type(document.getElementById("vh2o-admin-user-search-input"), "alex");

    expect(await findById("vh2o-admin-customer-search-error")).toHaveTextContent("Only admins can search customers");
    expect(document.querySelector('[id^="vh2o-admin-customer-row-"]')).toBeNull();
  });

  // The Home tab unmounts when the admin leaves it; MainApp holds this state so it survives.
  it("keeps the search, filter, and selected customer after visiting another tab", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderAdmin();
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "example.com");
    await user.click(document.getElementById("vh2o-admin-filter-active"));
    await user.click(await findById("vh2o-admin-customer-row-1042"));

    await user.click(document.getElementById("vh2o-top-nav-menu"));
    expect(document.getElementById("vh2o-admin-user-search-input")).not.toBeInTheDocument();
    await openHome(user);

    expect(document.getElementById("vh2o-admin-user-search-input")).toHaveValue("example.com");
    expect(document.getElementById("vh2o-admin-filter-active")).toHaveAttribute("aria-pressed", "true");
    await findById("vh2o-admin-user-card-1042");
  });
});

describe("Admin customer actions", () => {
  beforeEach(() => setWindow(1440, 900));
  afterEach(() => vi.useRealTimers());

  async function openCustomer(user, search, id, { details = false } = {}) {
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), search);
    await user.click(await findById(`vh2o-admin-customer-row-${id}`));
    await findById(`vh2o-admin-user-card-${id}`);
    if (details) {
      await user.click(document.getElementById(`vh2o-admin-user-details-toggle-${id}`));
    }
  }

  // Counter first (ROADMAP item F): Filled/Bought save at once, then offer Undo.
  it("saves a purchase at once, with no confirmation step, and offers Undo", async () => {
    const user = userEvent.setup();
    const context = renderAdmin({ adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 367, transactionId: 900 })) });
    await openCustomer(user, "alex", 1042);

    await user.type(document.getElementById("vh2o-admin-user-amount-input-1042"), "25");
    await user.type(document.getElementById("vh2o-admin-user-note-input-1042"), "5 gal jugs");
    const searchesBefore = context.searchCustomers.mock.calls.length;
    await user.click(document.getElementById("vh2o-admin-user-credit-btn-1042"));

    expect(context.adjustGallons).toHaveBeenCalledWith("p-1042", 25, "5 gal jugs");
    expect(document.getElementById("vh2o-admin-confirm-sheet")).toBeNull();
    expect(await findById("vh2o-admin-user-undo-bar-1042")).toHaveTextContent("Bought 25 gal. 342 → 367");
    expect(document.getElementById("vh2o-admin-user-undo-btn-1042")).toHaveTextContent("Undo (10s)");
    // Ready for the next entry.
    expect(document.getElementById("vh2o-admin-user-amount-input-1042")).toHaveValue("");
    expect(document.getElementById("vh2o-admin-user-note-input-1042")).toHaveValue("");
    // The list and the card re-fetch from the server to show the new balance.
    await waitFor(() => expect(context.searchCustomers.mock.calls.length).toBeGreaterThan(searchesBefore));
    expect(context.getCustomer).toHaveBeenLastCalledWith(1042);
  });

  it("records a fill as a negative amount", async () => {
    const user = userEvent.setup();
    const context = renderAdmin();
    await openCustomer(user, "alex", 1042);

    await user.type(document.getElementById("vh2o-admin-user-amount-input-1042"), "10");
    await user.click(document.getElementById("vh2o-admin-user-debit-btn-1042"));

    expect(context.adjustGallons).toHaveBeenCalledWith("p-1042", -10, "");
  });

  it("adds up jug sizes, sets a package size, and clears", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await openCustomer(user, "alex", 1042);
    const amount = document.getElementById("vh2o-admin-user-amount-input-1042");

    await user.click(document.getElementById("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(document.getElementById("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(document.getElementById("vh2o-admin-user-quick-fill-1-1042"));
    expect(amount).toHaveValue("11");
    expect(document.getElementById("vh2o-admin-user-debit-btn-1042")).toHaveTextContent("Filled: take off 11");

    await user.click(document.getElementById("vh2o-admin-user-quick-buy-100-1042"));
    expect(amount).toHaveValue("100");
    expect(document.getElementById("vh2o-admin-user-credit-btn-1042")).toHaveTextContent("Bought: add 100");

    await user.click(document.getElementById("vh2o-admin-user-amount-clear-1042"));
    expect(amount).toHaveValue("");
  });

  it("keeps Filled and Bought off until there's an amount, and won't fill past the balance", async () => {
    const user = userEvent.setup();
    const context = renderAdmin();
    await openCustomer(user, "brooks", 1051);

    expect(document.getElementById("vh2o-admin-user-credit-btn-1051")).toBeDisabled();
    expect(document.getElementById("vh2o-admin-user-debit-btn-1051")).toBeDisabled();
    // Only digits go in.
    await user.type(document.getElementById("vh2o-admin-user-amount-input-1051"), "-0");
    expect(document.getElementById("vh2o-admin-user-amount-input-1051")).toHaveValue("0");
    expect(document.getElementById("vh2o-admin-user-credit-btn-1051")).toBeDisabled();

    await user.clear(document.getElementById("vh2o-admin-user-amount-input-1051"));
    await user.type(document.getElementById("vh2o-admin-user-amount-input-1051"), "80");
    expect(document.getElementById("vh2o-admin-user-debit-btn-1051")).toBeDisabled();
    expect(document.getElementById("vh2o-admin-user-over-balance-1051")).toHaveTextContent("Only 75 gallons left");
    expect(document.getElementById("vh2o-admin-user-credit-btn-1051")).toBeEnabled();
    expect(context.adjustGallons).not.toHaveBeenCalled();
  });

  it("shows the server's error and offers no Undo when saving fails", async () => {
    const user = userEvent.setup();
    renderAdmin({ adjustGallons: vi.fn(async () => ({ ok: false, message: "Insufficient balance" })) });
    await openCustomer(user, "brooks", 1051);

    await user.type(document.getElementById("vh2o-admin-user-amount-input-1051"), "50");
    await user.click(document.getElementById("vh2o-admin-user-debit-btn-1051"));

    expect(await findById("vh2o-admin-user-adjust-error-1051")).toHaveTextContent("Insufficient balance");
    expect(document.getElementById("vh2o-admin-user-undo-bar-1051")).toBeNull();
    expect(document.getElementById("vh2o-admin-user-amount-input-1051")).toHaveValue("50");
  });

  it("Undo records a correction of that entry, which the customer sees", async () => {
    const user = userEvent.setup();
    const context = renderAdmin({
      adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 337, transactionId: 901 })),
      correctTransaction: vi.fn(async () => ({ ok: true })),
    });
    await openCustomer(user, "alex", 1042);

    await user.click(document.getElementById("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(document.getElementById("vh2o-admin-user-debit-btn-1042"));
    await user.click(await findById("vh2o-admin-user-undo-btn-1042"));

    expect(context.correctTransaction).toHaveBeenCalledWith(901, "Undone at the counter");
    expect(document.getElementById("vh2o-admin-user-undo-bar-1042")).toHaveTextContent("Undone. Balance back to 342.");
    expect(document.getElementById("vh2o-admin-user-undo-btn-1042")).toBeNull();
  });

  it("shows why Undo failed", async () => {
    const user = userEvent.setup();
    renderAdmin({
      adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 442, transactionId: 902 })),
      correctTransaction: vi.fn(async () => ({ ok: false, message: "Can't correct: the balance would go below zero" })),
    });
    await openCustomer(user, "alex", 1042);

    await user.click(document.getElementById("vh2o-admin-user-quick-buy-100-1042"));
    await user.click(document.getElementById("vh2o-admin-user-credit-btn-1042"));
    await user.click(await findById("vh2o-admin-user-undo-btn-1042"));

    expect(await findById("vh2o-admin-user-undo-error-1042")).toHaveTextContent("below zero");
  });

  it("offers Undo for 10 seconds only", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderAdmin({ adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 337, transactionId: 903 })) });
    await openCustomer(user, "alex", 1042);

    await user.click(document.getElementById("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(document.getElementById("vh2o-admin-user-debit-btn-1042"));
    await findById("vh2o-admin-user-undo-btn-1042");

    for (let second = 0; second < 9; second += 1) {
      await act(async () => { vi.advanceTimersByTime(1000); });
    }
    expect(document.getElementById("vh2o-admin-user-undo-btn-1042")).toHaveTextContent("Undo (1s)");
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(document.getElementById("vh2o-admin-user-undo-bar-1042")).toBeNull();
  });

  it("without the saved entry's id, points to Full history instead of Undo", async () => {
    const user = userEvent.setup();
    renderAdmin({ adjustGallons: vi.fn(async () => ({ ok: true, newBalance: 337, transactionId: null })) });
    await openCustomer(user, "alex", 1042);

    await user.click(document.getElementById("vh2o-admin-user-quick-fill-5-1042"));
    await user.click(document.getElementById("vh2o-admin-user-debit-btn-1042"));

    expect(await findById("vh2o-admin-user-undo-bar-1042")).toHaveTextContent("use Full history");
    expect(document.getElementById("vh2o-admin-user-undo-btn-1042")).toBeNull();
  });

  it("folds water type, email, history, and delete under Customer details", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await openCustomer(user, "brooks", 1051);

    const toggle = document.getElementById("vh2o-admin-user-details-toggle-1051");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("vh2o-admin-user-water-type-select-1051")).toBeNull();
    expect(document.getElementById("vh2o-admin-user-history-btn-1051")).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("vh2o-admin-user-water-type-select-1051")).toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-user-email-input-1051")).toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-user-delete-data-btn-1051")).toBeInTheDocument();
  });

  it("saves a sign-in email for a customer without a login", async () => {
    const user = userEvent.setup();
    const context = renderAdmin();
    await openCustomer(user, "brooks", 1051, { details: true });

    const save = document.getElementById("vh2o-admin-user-email-save-btn-1051");
    expect(save).toBeDisabled();
    // Blank can't be saved: an email can be added or corrected, not cleared.
    await user.type(document.getElementById("vh2o-admin-user-email-input-1051"), "   ");
    expect(save).toBeDisabled();
    await user.clear(document.getElementById("vh2o-admin-user-email-input-1051"));
    await user.type(document.getElementById("vh2o-admin-user-email-input-1051"), "dana@example.com");
    await user.click(save);

    expect(context.setCustomerEmail).toHaveBeenCalledWith("p-1051", "dana@example.com");
    expect(document.getElementById("vh2o-admin-user-email-saved-1051")).toHaveTextContent("Saved. We emailed them how to sign in with a code.");
  });

  it("tells staff to explain sign-in in person when an imported customer's welcome email didn't go out", async () => {
    const user = userEvent.setup();
    renderAdmin({ setCustomerEmail: vi.fn(async () => ({ ok: true, welcomeEmailSent: false })) });
    await openCustomer(user, "brooks", 1051, { details: true });

    await user.type(document.getElementById("vh2o-admin-user-email-input-1051"), "dana@example.com");
    await user.click(document.getElementById("vh2o-admin-user-email-save-btn-1051"));

    expect(document.getElementById("vh2o-admin-user-email-saved-1051")).toHaveTextContent(
      "Saved, but the welcome email didn't go out. Tell them to sign in at varietyh2o.com with this email.",
    );
  });

  it("offers no email field for a customer who already has a login", async () => {
    const user = userEvent.setup();
    renderAdmin();
    await openCustomer(user, "alex", 1042, { details: true });

    expect(document.getElementById("vh2o-admin-user-email-input-1042")).not.toBeInTheDocument();
  });

  it("shows the server's refusal when saving an email", async () => {
    const user = userEvent.setup();
    renderAdmin({ setCustomerEmail: vi.fn(async () => ({ ok: false, message: "Another customer already has this email" })) });
    await openCustomer(user, "brooks", 1051, { details: true });

    await user.type(document.getElementById("vh2o-admin-user-email-input-1051"), "taken@example.com");
    await user.click(document.getElementById("vh2o-admin-user-email-save-btn-1051"));

    expect(document.getElementById("vh2o-admin-user-email-error-1051")).toHaveTextContent("already has this email");
    expect(document.getElementById("vh2o-admin-user-email-saved-1051")).not.toBeInTheDocument();
  });

  it("adds a customer, then looks up the new customer number", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    const context = renderAdmin();
    await openHome(user);

    await user.click(document.getElementById("vh2o-admin-add-customer-btn"));
    // Every customer gets an email: they set up their own sign-in with it.
    expect(screen.getByLabelText(/^Email/)).toBeRequired();
    await user.type(screen.getByLabelText("Name"), "Gus New");
    await user.type(screen.getByLabelText(/^Email/), "gus@example.com");
    await user.click(document.getElementById("vh2o-admin-add-customer-submit"));

    expect(context.addCustomer).toHaveBeenCalledWith("Gus New", "gus@example.com");
    expect(document.getElementById("vh2o-admin-add-customer-form")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-user-search-input")).toHaveValue("1099");
  });

  // The new customer's card says whether the welcome email (ROADMAP item W) went out.
  const GUS = customer({ id: 1099, name: "Gus New", email: "gus@example.com" });
  async function addGus(user) {
    await openHome(user);
    await user.click(document.getElementById("vh2o-admin-add-customer-btn"));
    await user.type(screen.getByLabelText("Name"), "Gus New");
    await user.type(screen.getByLabelText(/^Email/), "gus@example.com");
    await user.click(document.getElementById("vh2o-admin-add-customer-submit"));
  }

  it("tells staff the new customer was emailed how to sign in", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderAdmin({ customers: [...CUSTOMERS, GUS] });
    await addGus(user);

    expect(await findById("vh2o-admin-add-customer-notice")).toHaveTextContent("Added Gus New. We emailed gus@example.com how to sign in.");
  });

  it("tells staff to explain sign-in in person when the welcome email didn't go out", async () => {
    setWindow(390, 844);
    const user = userEvent.setup();
    renderAdmin({
      customers: [...CUSTOMERS, GUS],
      addCustomer: vi.fn(async () => ({ ok: true, customerId: 1099, welcomeEmailSent: false })),
    });
    await addGus(user);

    // On a phone the card replaces the list, so the notice sits on the card.
    expect(await findById("vh2o-admin-add-customer-notice")).toHaveTextContent(
      "Added Gus New, but the welcome email didn't go out. Tell them to sign in at varietyh2o.com with gus@example.com.",
    );

    // Another customer's card doesn't carry it.
    await user.click(document.getElementById("vh2o-admin-back-btn"));
    await user.clear(document.getElementById("vh2o-admin-user-search-input"));
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "Alex");
    await user.click(await findById("vh2o-admin-customer-row-1042"));
    await findById("vh2o-admin-customer-detail");
    expect(document.getElementById("vh2o-admin-add-customer-notice")).not.toBeInTheDocument();
  });

  it("keeps the Add customer form open with the server's error", async () => {
    const user = userEvent.setup();
    renderAdmin({ addCustomer: vi.fn(async () => ({ ok: false, message: "Another customer already has this email" })) });
    await openHome(user);

    await user.click(document.getElementById("vh2o-admin-add-customer-btn"));
    await user.type(screen.getByLabelText("Name"), "Gus New");
    await user.type(screen.getByLabelText(/^Email/), "taken@example.com");
    await user.click(document.getElementById("vh2o-admin-add-customer-submit"));

    expect(document.getElementById("vh2o-admin-add-customer-error")).toHaveTextContent("Another customer already has this email");
  });

  it("deletes a customer's personal data only after their customer ID is typed", async () => {
    const user = userEvent.setup();
    const context = renderAdmin();
    await openCustomer(user, "alex", 1042, { details: true });

    await user.click(document.getElementById("vh2o-admin-user-delete-data-btn-1042"));
    const confirm = document.getElementById("vh2o-admin-user-delete-data-confirm-btn-1042");
    expect(confirm).toBeDisabled();

    await user.type(document.getElementById("vh2o-admin-user-delete-data-input-1042"), "1043");
    expect(confirm).toBeDisabled();

    await user.clear(document.getElementById("vh2o-admin-user-delete-data-input-1042"));
    await user.type(document.getElementById("vh2o-admin-user-delete-data-input-1042"), "1042");
    await user.click(confirm);

    expect(context.anonymizeCustomer).toHaveBeenCalledTimes(1);
    expect(context.anonymizeCustomer).toHaveBeenCalledWith("p-1042");
  });

  it("cancelling the delete leaves the customer alone", async () => {
    const user = userEvent.setup();
    const context = renderAdmin();
    await openCustomer(user, "alex", 1042, { details: true });

    await user.click(document.getElementById("vh2o-admin-user-delete-data-btn-1042"));
    await user.type(document.getElementById("vh2o-admin-user-delete-data-input-1042"), "1042");
    await user.click(document.getElementById("vh2o-admin-user-delete-data-cancel-btn-1042"));

    expect(context.anonymizeCustomer).not.toHaveBeenCalled();
    expect(document.getElementById("vh2o-admin-user-delete-data-confirm-1042")).not.toBeInTheDocument();
  });

  it("shows the server's error if deleting fails", async () => {
    const user = userEvent.setup();
    renderAdmin({ anonymizeCustomer: vi.fn(async () => ({ ok: false, message: "Only admins can delete customer data" })) });
    await openCustomer(user, "alex", 1042, { details: true });

    await user.click(document.getElementById("vh2o-admin-user-delete-data-btn-1042"));
    await user.type(document.getElementById("vh2o-admin-user-delete-data-input-1042"), "1042");
    await user.click(document.getElementById("vh2o-admin-user-delete-data-confirm-btn-1042"));

    expect(document.getElementById("vh2o-admin-user-delete-data-error-1042")).toHaveTextContent("Only admins can delete customer data");
  });

  it("marks a deleted customer and offers neither an email field nor another delete", async () => {
    const user = userEvent.setup();
    const deleted = customer({ id: 1099, name: "Deleted customer", anonymizedAt: now });
    renderAdmin({ customers: [...CUSTOMERS, deleted] });
    await openCustomer(user, "deleted", 1099, { details: true });

    expect(document.getElementById("vh2o-admin-user-data-deleted-1099")).toBeInTheDocument();
    // Nothing to fill or buy on a deleted record.
    expect(document.getElementById("vh2o-admin-user-counter-1099")).toBeNull();
    expect(document.getElementById("vh2o-admin-user-email-input-1099")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-user-delete-data-btn-1099")).not.toBeInTheDocument();
    // History stays available: the transaction records are kept.
    expect(document.getElementById("vh2o-admin-user-history-btn-1099")).toBeInTheDocument();
  });
});

describe("Admin history: correcting a mistake", () => {
  beforeEach(() => setWindow(1440, 900));

  const HISTORY = [
    // Newest first, like fetchUserHistory(): a correction of #3, then #3 itself, a fill, a purchase, a forfeit-free history.
    { id: 4, amount: 50, previousBalance: 45, newBalance: 95, note: "Rang up 50 instead of 5", displayTime: "today", type: "credit", kind: "correction", correctsTransactionId: 3 },
    { id: 3, amount: -50, previousBalance: 95, newBalance: 45, note: "", displayTime: "today", type: "debit", kind: "fill", correctsTransactionId: null },
    { id: 2, amount: -5, previousBalance: 100, newBalance: 95, note: "", displayTime: "today", type: "debit", kind: "fill", correctsTransactionId: null },
    { id: 1, amount: 100, previousBalance: 0, newBalance: 100, note: "Paid for 100", displayTime: "today", type: "credit", kind: "purchase", correctsTransactionId: null },
  ];

  async function openHistoryFor(user, context) {
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "alex");
    await user.click(await findById("vh2o-admin-customer-row-1042"));
    await user.click(await findById("vh2o-admin-user-details-toggle-1042"));
    await user.click(await findById("vh2o-admin-user-history-btn-1042"));
    await findById("vh2o-admin-history-row-1");
    return context;
  }

  it("labels entries by kind and offers a correction only for uncorrected purchases and fills", async () => {
    const user = userEvent.setup();
    const context = renderAdmin({ fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: HISTORY })) });
    await openHistoryFor(user, context);

    expect(document.getElementById("vh2o-admin-history-row-4")).toHaveTextContent("Correction 50 gal");
    expect(document.getElementById("vh2o-admin-history-row-4")).toHaveTextContent("Rang up 50 instead of 5");
    expect(document.getElementById("vh2o-admin-history-corrected-3")).toHaveTextContent("Corrected");
    // Not for the correction itself, nor the entry it already reversed.
    expect(document.getElementById("vh2o-admin-history-correct-btn-4")).toBeNull();
    expect(document.getElementById("vh2o-admin-history-correct-btn-3")).toBeNull();
    expect(document.getElementById("vh2o-admin-history-correct-btn-2")).toBeInTheDocument();
    expect(document.getElementById("vh2o-admin-history-correct-btn-1")).toBeInTheDocument();
  });

  it("records a correction with the required note, then reloads the history and the customer", async () => {
    const user = userEvent.setup();
    const context = renderAdmin({
      fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: HISTORY })),
      correctTransaction: vi.fn(async () => ({ ok: true })),
    });
    await openHistoryFor(user, context);
    const historyLoads = context.fetchUserHistory.mock.calls.length;
    const customerLoads = context.getCustomer.mock.calls.length;

    await user.click(document.getElementById("vh2o-admin-history-correct-btn-2"));
    const submit = document.getElementById("vh2o-admin-history-correct-submit-2");
    expect(submit).toBeDisabled();
    await user.type(document.getElementById("vh2o-admin-history-correct-note-2"), "Wrong customer");
    await user.click(submit);

    expect(context.correctTransaction).toHaveBeenCalledWith(2, "Wrong customer");
    await waitFor(() => expect(context.fetchUserHistory.mock.calls.length).toBeGreaterThan(historyLoads));
    await waitFor(() => expect(context.getCustomer.mock.calls.length).toBeGreaterThan(customerLoads));
    expect(document.getElementById("vh2o-admin-history-correct-form-2")).toBeNull();
  });

  it("keeps the form open with the server's refusal", async () => {
    const user = userEvent.setup();
    const context = renderAdmin({
      fetchUserHistory: vi.fn(async () => ({ ok: true, transactions: HISTORY })),
      correctTransaction: vi.fn(async () => ({ ok: false, message: "Can't correct: the balance would go below zero (the customer has 95 gallons)" })),
    });
    await openHistoryFor(user, context);

    await user.click(document.getElementById("vh2o-admin-history-correct-btn-1"));
    await user.type(document.getElementById("vh2o-admin-history-correct-note-1"), "Wrong customer");
    await user.click(document.getElementById("vh2o-admin-history-correct-submit-1"));

    expect(await findById("vh2o-admin-history-correct-error")).toHaveTextContent("below zero");
    expect(document.getElementById("vh2o-admin-history-correct-form-1")).toBeInTheDocument();
  });

  it("hides 'Member since' when the join date is unknown, and shows it when known", async () => {
    const user = userEvent.setup();
    renderAdmin({
      customers: [
        customer({ id: 1201, name: "Nell Unknown", memberSince: null }),
        customer({ id: 1202, name: "Nora Known", memberSince: "March 2024" }),
      ],
    });
    await openHome(user);
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "nell");
    await user.click(await findById("vh2o-admin-customer-row-1201"));
    await user.click(await findById("vh2o-admin-user-details-toggle-1201"));
    expect(await findById("vh2o-admin-user-card-1201")).not.toHaveTextContent("Member since");

    await user.clear(document.getElementById("vh2o-admin-user-search-input"));
    await user.type(document.getElementById("vh2o-admin-user-search-input"), "nora");
    await user.click(await findById("vh2o-admin-customer-row-1202"));
    await user.click(await findById("vh2o-admin-user-details-toggle-1202"));
    expect(await findById("vh2o-admin-user-card-1202")).toHaveTextContent("Member since March 2024");
  });
});
