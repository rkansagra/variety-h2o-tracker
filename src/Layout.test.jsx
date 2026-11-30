import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { createSupabaseMock } from "./test/supabaseMock.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { Capacitor } = await import("@capacitor/core");
const { sizeClassFor, useSizeClass } = await import("./lib/ui.js");
const { MainApp } = await import("./screens/MainApp.jsx");
const { UserContext } = await import("./userContext.js");
const { MenuContext } = await import("./menuContext.js");
const { MENU_CONTEXT_FIXTURE } = await import("./test/menuFixture.js");

describe("sizeClassFor", () => {
  it("splits by width at 600px and 1024px", () => {
    expect(sizeClassFor(390, 844)).toBe("phone");
    expect(sizeClassFor(599, 900)).toBe("phone");
    expect(sizeClassFor(600, 900)).toBe("tablet");
    expect(sizeClassFor(1023, 900)).toBe("tablet");
    expect(sizeClassFor(1024, 900)).toBe("desktop");
    expect(sizeClassFor(2560, 1440)).toBe("desktop");
  });

  it("keeps short windows (e.g. a phone in landscape) on the phone layout", () => {
    expect(sizeClassFor(844, 390)).toBe("phone");
    expect(sizeClassFor(1400, 499)).toBe("phone");
    expect(sizeClassFor(1400, 500)).toBe("desktop");
  });
});

describe("useSizeClass", () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  const resizeTo = (width, height) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
    window.dispatchEvent(new Event("resize"));
  };

  afterEach(() => {
    resizeTo(original.width, original.height);
  });

  it("follows the window as it is resized", () => {
    resizeTo(390, 844);
    const { result } = renderHook(() => useSizeClass());
    expect(result.current).toBe("phone");

    act(() => resizeTo(820, 1180));
    expect(result.current).toBe("tablet");

    act(() => resizeTo(1440, 900));
    expect(result.current).toBe("desktop");
  });
});

describe("Customer screens by size class", () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  const setWindow = (width, height) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  };
  afterEach(() => setWindow(original.width, original.height));

  const me = { id: 1042, role: "user", name: "Alex Rivera", email: "alex@example.com", gallons: 342, authUserId: "u1", memberSince: "3/14/2025" };
  function renderApp({ currentUser = me, notifications, path = "/" } = {}) {
    const context = {
      currentUser, isLoading: false,
      notifications: notifications ?? [{ id: 1, userId: 1042, type: "debit", amount: -5, previousBalance: 347, newBalance: 342, timestamp: new Date().toISOString(), displayTime: "Today" }],
      logout: vi.fn(), adjustGallons: vi.fn(), fetchUserHistory: vi.fn(), updateWaterType: vi.fn(), setCustomerEmail: vi.fn(),
      biometricAvailable: false, biometryType: 0, biometricLockEnabled: false, isBiometricLocked: false,
      enableBiometricLock: vi.fn(), disableBiometricLock: vi.fn(),
    };
    render(
      <MemoryRouter initialEntries={[path]}>
        <UserContext.Provider value={context}><MenuContext.Provider value={MENU_CONTEXT_FIXTURE}>
          <MainApp />
        </MenuContext.Provider></UserContext.Provider>
      </MemoryRouter>
    );
  }

  // Netlify's free plan pins a badge to the web's bottom-right corner, so the web's tabs go at the
  // top; the Android app (no badge) keeps them at the bottom.
  it("phone tabs: under the logo, above the content, on the web", () => {
    setWindow(390, 844);
    renderApp({ path: "/menu" });
    const header = document.getElementById("vh2o-app-header");
    const tabs = document.getElementById("vh2o-bottom-nav");
    expect(header.nextElementSibling).toBe(tabs);
    expect(document.getElementById("vh2o-app-content").compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("phone tabs: at the bottom in the Android app", () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    try {
      setWindow(390, 844);
      renderApp({ path: "/menu" });
      const tabs = document.getElementById("vh2o-bottom-nav");
      expect(document.getElementById("vh2o-app-header").nextElementSibling).toBeNull();
      expect(document.getElementById("vh2o-app-content").nextElementSibling).toBe(tabs);
    } finally {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    }
  });

  it("desktop menu: a category list beside the first category's items, switchable", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderApp({ path: "/menu" });

    expect(document.getElementById("vh2o-menu-categories-grid")).not.toBeInTheDocument();
    expect(document.getElementById("vh2o-menu-category-link-water")).toHaveAttribute("aria-current", "true");
    expect(document.getElementById("vh2o-menu-items")).toBeInTheDocument();

    await user.click(document.getElementById("vh2o-menu-category-link-ice-cream"));
    expect(document.getElementById("vh2o-menu-category-link-ice-cream")).toHaveAttribute("aria-current", "true");
    expect(document.getElementById("vh2o-menu-category-title")).toHaveTextContent("Ice Cream");
  });

  it("phone menu: the category grid first, then a category's items with a way back", async () => {
    setWindow(390, 844);
    const user = userEvent.setup();
    renderApp({ path: "/menu" });

    expect(document.getElementById("vh2o-menu-category-list")).not.toBeInTheDocument();
    await user.click(document.getElementById("vh2o-menu-category-card-water"));
    expect(document.getElementById("vh2o-menu-items")).toBeInTheDocument();
    await user.click(document.getElementById("vh2o-menu-back-btn"));
    expect(document.getElementById("vh2o-menu-categories-grid")).toBeInTheDocument();
  });

  it("home keeps the profile and history as separate blocks for the size-class layouts", async () => {
    setWindow(1440, 900);
    const user = userEvent.setup();
    renderApp();
    await user.click(document.getElementById("vh2o-top-nav-tracker"));

    expect(document.getElementById("vh2o-tracker-home")).toHaveClass("vh2o-home");
    expect(document.getElementById("vh2o-tracker-profile")).toHaveClass("vh2o-home-profile");
    expect(document.getElementById("vh2o-tracker-history")).toContainElement(
      document.getElementById("vh2o-tracker-notification-card-1")
    );
  });

  // Hidden until there's a rewards program: a balance-based tier dropped every time a customer
  // filled up, and unlocked nothing (ROADMAP item L).
  it("labels a correction in the customer's history, with its note, and hides an unknown join date", async () => {
    const user = userEvent.setup();
    renderApp({
      currentUser: { ...me, memberSince: null },
      notifications: [
        { id: 7, userId: 1042, type: "credit", kind: "correction", amount: 50, previousBalance: 292, newBalance: 342, note: "Rang up 50 instead of 5", timestamp: new Date().toISOString(), displayTime: "Today" },
        { id: 6, userId: 1042, type: "debit", kind: "fill", amount: -50, previousBalance: 342, newBalance: 292, note: "", timestamp: new Date(Date.now() - 60000).toISOString(), displayTime: "Today" },
      ],
    });
    await user.click(document.getElementById("vh2o-top-nav-tracker") || document.getElementById("vh2o-bottom-nav-tracker"));

    expect(document.getElementById("vh2o-tracker-notification-card-7")).toHaveTextContent("Correction");
    expect(document.getElementById("vh2o-tracker-notification-note-7")).toHaveTextContent("Rang up 50 instead of 5");
    expect(document.getElementById("vh2o-tracker-notification-card-6")).toHaveTextContent("Filled");
    expect(document.getElementById("vh2o-tracker-member-since")).toBeNull();
  });

  it("shows the customer's balance without a reward-tier badge", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(document.getElementById("vh2o-top-nav-tracker") || document.getElementById("vh2o-bottom-nav-tracker"));

    expect(document.getElementById("vh2o-tracker-points-pill")).toBeInTheDocument();
    expect(document.getElementById("vh2o-tracker-tier-badge")).toBeNull();
  });
});
