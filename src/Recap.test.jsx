import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { createSupabaseMock } from "./test/supabaseMock.js";
import { fakeAdminServer } from "./test/fakeAdminServer.js";
import {
  hasEnoughVisits, isRecapMonth, recapCardText, recapPeriod, recapSummary, visitRange,
} from "./lib/recap.js";

vi.mock("./lib/supabaseClient", () => {
  const { client } = createSupabaseMock();
  return { supabase: client };
});

const { MainApp } = await import("./screens/MainApp.jsx");
const { UserContext } = await import("./userContext.js");

// The quarterly recap card (ROADMAP item Q).

const STATS = {
  gallonsFilled: 142, visits: 12, bottlesAvoided: 1075, favoriteWeekday: "Saturday",
  firstVisit: "2026-10-03", lastVisit: "2026-12-02", customerSince: "2024-03-14",
};

describe("recap helpers", () => {
  it("covers the last full quarter: January shows October-December of the year before", () => {
    expect(recapPeriod("2027-01-05")).toEqual({
      year: 2026, label: "Oct–Dec 2026", title: "Your Oct–Dec 2026 at Variety H2O", start: "2026-10-01", end: "2026-12-31",
    });
    expect(recapPeriod("2027-04-01")).toMatchObject({ label: "Jan–Mar 2027", start: "2027-01-01", end: "2027-03-31" });
    expect(recapPeriod("2027-07-31")).toMatchObject({ label: "Apr–Jun 2027", start: "2027-04-01", end: "2027-06-30" });
    expect(recapPeriod("2027-10-15")).toMatchObject({ label: "Jul–Sep 2027", start: "2027-07-01", end: "2027-09-30" });
    // Any other month means the quarter before the current one, too.
    expect(recapPeriod("2027-05-20")).toMatchObject({ label: "Jan–Mar 2027" });
    expect(recapPeriod("2026-12-03")).toMatchObject({ label: "Jul–Sep 2026" });
  });

  it("is offered in January, April, July, and October, Tucson time", () => {
    for (const day of ["2027-01-01", "2027-04-30", "2027-07-15", "2027-10-31"]) expect(isRecapMonth(day)).toBe(true);
    for (const day of ["2026-12-31", "2027-02-01", "2027-03-15", "2027-06-30", "2027-11-01"]) expect(isRecapMonth(day)).toBe(false);
    // 06:00 UTC on Jan 1 is still 11 PM on Dec 31 in Tucson, and 06:00 UTC on Feb 1 is still
    // 11 PM on Jan 31.
    expect(isRecapMonth(new Date("2027-01-01T06:00:00Z"))).toBe(false);
    expect(isRecapMonth(new Date("2027-01-01T08:00:00Z"))).toBe(true);
    expect(isRecapMonth(new Date("2027-02-01T06:00:00Z"))).toBe(true);
  });

  it("needs at least 3 visits", () => {
    expect(hasEnoughVisits({ ...STATS, visits: 2 })).toBe(false);
    expect(hasEnoughVisits({ ...STATS, visits: 3 })).toBe(true);
    expect(hasEnoughVisits(null)).toBe(false);
  });

  it("writes the date range compactly", () => {
    expect(visitRange("2026-10-03", "2026-12-02")).toBe("Oct 3 – Dec 2, 2026");
    expect(visitRange("2026-12-30", "2027-01-04")).toBe("Dec 30, 2026 – Jan 4, 2027");
    expect(visitRange("2026-10-03", "2026-10-03")).toBe("Oct 3, 2026");
    expect(visitRange(null, null)).toBe("");
  });

  it("puts the stats, the shop, and its website on the card", () => {
    const text = recapCardText(STATS, recapPeriod("2027-01-05"));
    expect(text.headline).toEqual({ value: "142", label: "gallons filled" });
    expect(text.rows).toEqual([
      { value: "12", label: "visits" },
      { value: "1,075", label: "plastic bottles skipped" },
      { value: "Saturdays", label: "favorite refill day" },
      { value: "March 2024", label: "customer since" },
    ]);
    expect(text.website).toBe("varietyh2o.com");
    expect(recapSummary(text)).toBe(
      "Your Oct–Dec 2026 at Variety H2O. Oct 3 – Dec 2, 2026. 142 gallons filled. 12 visits. "
      + "1,075 plastic bottles skipped. Saturdays favorite refill day. March 2024 customer since.",
    );
  });

  it("leaves out what isn't known", () => {
    const text = recapCardText({ ...STATS, favoriteWeekday: null, customerSince: null }, recapPeriod("2027-01-05"));
    expect(text.rows.map((r) => r.label)).toEqual(["visits", "plastic bottles skipped"]);
  });
});

// ---------- Screens ----------

const ME = { id: 1042, profileId: "p-1042", role: "user", name: "Alex Rivera", email: "alex@example.com", gallons: 342, authUserId: "u1", memberSince: "March 2024" };
const ADMIN = { id: 1, role: "admin", name: "Store Owner", email: "owner@example.com", gallons: 0, authUserId: "a1" };

let currentPath = "";
function PathProbe() {
  currentPath = useLocation().pathname;
  return null;
}

function renderAt(path, { currentUser = ME, stats = STATS, ...overrides } = {}) {
  const context = {
    currentUser, isLoading: false, notifications: [], historyUnavailable: false,
    fetchMyHistory: vi.fn(async () => ({ ok: true, entries: [], hasMore: false })),
    fetchMyRecapStats: vi.fn(async () => ({ ok: true, stats })),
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
    </MemoryRouter>,
  );
  return context;
}

// Only Date is faked, so waitFor's timers still run.
function setToday(iso) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

// jsdom has no canvas. A stand-in 2D context that records every string drawn on the card, and a
// toBlob that hands back a small PNG blob.
let drawnText = [];
function stubCanvas() {
  drawnText = [];
  const target = {
    fillText: (value) => drawnText.push(String(value)),
    measureText: (value) => ({ width: String(value).length * 30 }),
  };
  const ctx = new Proxy(target, {
    get: (t, prop) => (prop in t ? t[prop] : () => {}),
    set: (t, prop, value) => { t[prop] = value; return true; },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["png"], { type: "image/png" })));
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,UE5H");
}

function setShareSupport(supported) {
  const share = vi.fn(async () => {});
  Object.defineProperty(navigator, "share", { value: supported ? share : undefined, configurable: true });
  Object.defineProperty(navigator, "canShare", { value: supported ? () => true : undefined, configurable: true });
  return share;
}

beforeEach(() => {
  stubCanvas();
  setShareSupport(false);
  vi.mocked(Filesystem.writeFile).mockClear();
  vi.mocked(Share.share).mockClear().mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
});

describe("Home: the recap banner", () => {
  it("shows in January, for October-December, to a customer with enough visits, and opens /recap", async () => {
    setToday("2027-01-05T19:00:00Z");
    const user = userEvent.setup();
    const context = renderAt("/");

    await waitFor(() => expect(document.getElementById("vh2o-tracker-recap-banner")).toBeInTheDocument());
    expect(context.fetchMyRecapStats).toHaveBeenCalledWith({ start: "2026-10-01", end: "2026-12-31" });
    expect(document.getElementById("vh2o-tracker-recap-banner")).toHaveTextContent("Your Oct–Dec 2026 at Variety H2O");

    await user.click(document.getElementById("vh2o-tracker-recap-open-btn"));
    expect(currentPath).toBe("/recap");
  });

  it.each(["2026-12-31T19:00:00Z", "2027-02-01T19:00:00Z"])("isn't shown, or even loaded, outside a recap month (%s)", async (now) => {
    setToday(now);
    const context = renderAt("/");
    await waitFor(() => expect(document.getElementById("vh2o-tracker-history-empty")).toBeInTheDocument());
    expect(context.fetchMyRecapStats).not.toHaveBeenCalled();
    expect(document.getElementById("vh2o-tracker-recap-banner")).toBeNull();
  });

  it("isn't shown below 3 visits", async () => {
    setToday("2027-01-05T19:00:00Z");
    const context = renderAt("/", { stats: { ...STATS, visits: 2 } });
    await waitFor(() => expect(context.fetchMyRecapStats).toHaveBeenCalled());
    expect(document.getElementById("vh2o-tracker-recap-banner")).toBeNull();
  });

  it("isn't shown when the stats can't be loaded", async () => {
    setToday("2027-01-05T19:00:00Z");
    const context = renderAt("/", { fetchMyRecapStats: vi.fn(async () => ({ ok: false, message: "network down" })) });
    await waitFor(() => expect(context.fetchMyRecapStats).toHaveBeenCalled());
    expect(document.getElementById("vh2o-tracker-recap-banner")).toBeNull();
    // Nothing alarming on Home for an optional extra.
    expect(document.body).not.toHaveTextContent("network down");
  });

  it("shows in the Android app too", async () => {
    setToday("2027-01-05T19:00:00Z");
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    renderAt("/");
    await waitFor(() => expect(document.getElementById("vh2o-tracker-recap-banner")).toBeInTheDocument());
  });
});

describe("/history: the recap-month link", () => {
  it("links to the recap in a recap month, once there are enough visits", async () => {
    setToday("2027-07-15T19:00:00Z");
    const user = userEvent.setup();
    const context = renderAt("/history");
    await waitFor(() => expect(document.getElementById("vh2o-history-recap-link")).toBeInTheDocument());
    expect(context.fetchMyRecapStats).toHaveBeenCalledWith({ start: "2027-04-01", end: "2027-06-30" });
    await user.click(document.getElementById("vh2o-history-recap-link"));
    expect(currentPath).toBe("/recap");
  });

  it("has no link outside a recap month", async () => {
    setToday("2027-06-15T19:00:00Z");
    const context = renderAt("/history");
    await waitFor(() => expect(document.getElementById("vh2o-history-empty")).toBeInTheDocument());
    expect(context.fetchMyRecapStats).not.toHaveBeenCalled();
    expect(document.getElementById("vh2o-history-recap-link")).toBeNull();
  });

  it("has no link below 3 visits", async () => {
    setToday("2027-01-05T19:00:00Z");
    const context = renderAt("/history", { stats: { ...STATS, visits: 1 } });
    await waitFor(() => expect(context.fetchMyRecapStats).toHaveBeenCalled());
    await waitFor(() => expect(document.getElementById("vh2o-history-empty")).toBeInTheDocument());
    expect(document.getElementById("vh2o-history-recap-link")).toBeNull();
  });
});

describe("/recap: preview and share", () => {
  beforeEach(() => setToday("2027-01-05T19:00:00Z"));

  it("draws the card with no name, email, customer number, or balance on it", async () => {
    renderAt("/recap");
    await waitFor(() => expect(document.getElementById("vh2o-recap-card")).toBeInTheDocument());
    const card = document.getElementById("vh2o-recap-card");
    expect(card).toHaveAttribute("width", "1080");
    expect(card).toHaveAttribute("height", "1920");
    expect(card).toHaveAttribute("role", "img");
    expect(card.getAttribute("aria-label")).toContain("142 gallons filled");

    // RecapCard draws in an effect, which can run just after the canvas appears: wait for it.
    await waitFor(() => expect(drawnText.join(" | ")).toContain("142"));
    const drawn = drawnText.join(" | ");
    expect(drawn).toContain("varietyh2o.com");
    for (const secret of ["Alex", "Rivera", "alex@example.com", "1042", "342"]) {
      expect(drawn).not.toContain(secret);
      expect(card.getAttribute("aria-label")).not.toContain(secret);
    }
  });

  it("shares the image through the share sheet when the browser can", async () => {
    const share = setShareSupport(true);
    const user = userEvent.setup();
    renderAt("/recap");
    await waitFor(() => expect(document.getElementById("vh2o-recap-share-btn")).toBeInTheDocument());
    expect(document.getElementById("vh2o-recap-download-btn")).toBeNull();
    // Nothing is shared until the customer taps.
    expect(share).not.toHaveBeenCalled();

    await user.click(document.getElementById("vh2o-recap-share-btn"));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const [{ files, title, text }] = share.mock.calls[0];
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("variety-h2o-recap.png");
    expect(files[0].type).toBe("image/png");
    expect(title).toBe("Your Oct–Dec 2026 at Variety H2O");
    expect(text).toContain("varietyh2o.com");
    expect(text).not.toContain("Alex");
  });

  it("closing the share sheet isn't an error", async () => {
    const share = setShareSupport(true);
    share.mockRejectedValueOnce(Object.assign(new Error("cancelled"), { name: "AbortError" }));
    const user = userEvent.setup();
    renderAt("/recap");
    await waitFor(() => expect(document.getElementById("vh2o-recap-share-btn")).toBeInTheDocument());
    await user.click(document.getElementById("vh2o-recap-share-btn"));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(document.getElementById("vh2o-recap-share-error")).toBeNull();
  });

  it("offers a PNG download where the browser can't share images", async () => {
    const createObjectURL = vi.fn(() => "blob:recap");
    Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: vi.fn(), configurable: true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
      expect(this.download).toBe("variety-h2o-recap.png");
      expect(this.href).toBe("blob:recap");
    });
    const user = userEvent.setup();
    renderAt("/recap");
    await waitFor(() => expect(document.getElementById("vh2o-recap-download-btn")).toBeInTheDocument());
    expect(document.getElementById("vh2o-recap-share-btn")).toBeNull();

    await user.click(document.getElementById("vh2o-recap-download-btn"));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(createObjectURL.mock.calls[0][0].name).toBe("variety-h2o-recap.png");
  });

  it("says how many visits it takes when there aren't enough yet", async () => {
    renderAt("/recap", { stats: { ...STATS, visits: 2 } });
    await waitFor(() => expect(document.getElementById("vh2o-recap-not-enough")).toHaveTextContent("3 visits"));
    expect(document.getElementById("vh2o-recap-card")).toBeNull();
    expect(document.getElementById("vh2o-recap-download-btn")).toBeNull();
  });

  it("says so when the stats can't be loaded", async () => {
    renderAt("/recap", { fetchMyRecapStats: vi.fn(async () => ({ ok: false, message: "network down" })) });
    await waitFor(() => expect(document.getElementById("vh2o-recap-error")).toBeInTheDocument());
    expect(document.getElementById("vh2o-recap-card")).toBeNull();
  });

  it("sends the admin to the counter", async () => {
    const context = renderAt("/recap", { currentUser: ADMIN });
    await waitFor(() => expect(currentPath).toBe("/admin"));
    expect(context.fetchMyRecapStats).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor Home", async () => {
    renderAt("/recap", { currentUser: null });
    await waitFor(() => expect(currentPath).not.toBe("/recap"));
  });

  it("sends everyone Home outside a recap month", async () => {
    setToday("2027-02-02T19:00:00Z");
    const context = renderAt("/recap");
    await waitFor(() => expect(currentPath).toBe("/"));
    expect(context.fetchMyRecapStats).not.toHaveBeenCalled();
  });

  describe("in the Android app", () => {
    beforeEach(() => vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true));

    it("writes the PNG to the cache folder and opens Android's share sheet on it", async () => {
      const user = userEvent.setup();
      renderAt("/recap");
      // The webview has no Web Share API (setShareSupport(false)), but the app shares natively.
      await waitFor(() => expect(document.getElementById("vh2o-recap-share-btn")).toBeInTheDocument());
      expect(document.getElementById("vh2o-recap-download-btn")).toBeNull();
      expect(Share.share).not.toHaveBeenCalled();

      await user.click(document.getElementById("vh2o-recap-share-btn"));

      await waitFor(() => expect(Share.share).toHaveBeenCalledTimes(1));
      expect(Filesystem.writeFile).toHaveBeenCalledWith({ path: "variety-h2o-recap.png", data: "UE5H", directory: "CACHE" });
      const [options] = vi.mocked(Share.share).mock.calls[0];
      expect(options.files).toEqual(["file:///data/cache/variety-h2o-recap.png"]);
      expect(options.title).toBe("Your Oct–Dec 2026 at Variety H2O");
      expect(options.text).toContain("varietyh2o.com");
      expect(options.text).not.toContain("Alex");
      expect(document.getElementById("vh2o-recap-share-error")).toBeNull();
    });

    it("closing Android's share sheet isn't an error", async () => {
      vi.mocked(Share.share).mockRejectedValueOnce(new Error("Share canceled"));
      const user = userEvent.setup();
      renderAt("/recap");
      await waitFor(() => expect(document.getElementById("vh2o-recap-share-btn")).toBeInTheDocument());
      await user.click(document.getElementById("vh2o-recap-share-btn"));
      await waitFor(() => expect(Share.share).toHaveBeenCalled());
      expect(document.getElementById("vh2o-recap-share-error")).toBeNull();
    });

    it("says so when the image can't be saved for sharing", async () => {
      vi.mocked(Filesystem.writeFile).mockRejectedValueOnce(new Error("No space left"));
      const user = userEvent.setup();
      renderAt("/recap");
      await waitFor(() => expect(document.getElementById("vh2o-recap-share-btn")).toBeInTheDocument());
      await user.click(document.getElementById("vh2o-recap-share-btn"));
      await waitFor(() => expect(document.getElementById("vh2o-recap-share-error")).toBeInTheDocument());
      expect(Share.share).not.toHaveBeenCalled();
    });
  });
});
