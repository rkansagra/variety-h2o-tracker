import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { BiometryType } from "@aparajita/capacitor-biometric-auth";
import { Capacitor } from "@capacitor/core";
// None of these modules import the Supabase client, so no mock is needed here.
import {
  mapProfileToUser, isActiveCustomer, mapTransactionToNotification, capNotificationsPerUser, ledgerLabel,
} from "./lib/customers.js";
import { formatMemberSince, slugify } from "./lib/format.js";
import { biometryLabel } from "./lib/biometrics.js";
import { authRedirectUrl } from "./lib/urls.js";
import { buttonProps } from "./lib/ui.js";

describe("buttonProps", () => {
  it("makes an element focusable and announced as a button", () => {
    const props = buttonProps(() => {});
    expect(props.role).toBe("button");
    expect(props.tabIndex).toBe(0);
  });

  it("activates on click, Enter, and Space -- but not other keys", () => {
    const onActivate = vi.fn();
    const props = buttonProps(onActivate);
    const key = (k) => ({ key: k, preventDefault: vi.fn() });

    props.onClick();
    props.onKeyDown(key("Enter"));
    props.onKeyDown(key(" "));
    props.onKeyDown(key("a"));

    expect(onActivate).toHaveBeenCalledTimes(3);
  });

  it("stops Space from also scrolling the page", () => {
    const event = { key: " ", preventDefault: vi.fn() };
    buttonProps(() => {}).onKeyDown(event);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

describe("authRedirectUrl", () => {
  afterEach(() => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  });

  it("returns this site's /login on the web, so previews and localhost come back to themselves", () => {
    expect(authRedirectUrl()).toBe(`${window.location.origin}/login`);
  });

  it("returns the live site's /login in the native app, whose own origin no browser can reach", () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    expect(authRedirectUrl()).toBe("https://varietyh2o.com/login");
  });
});

describe("mapProfileToUser", () => {
  it("maps a profiles row onto the shape the UI reads", () => {
    const profile = {
      id: "profile-uuid",
      auth_user_id: "auth-uuid",
      email: "Jane@Example.com",
      role: "admin",
      gallons: 12,
      name: "Jane",
      member_since: "2024-01-01",
      legacy_id: 42,
      water_type: "purified",
      last_transaction_at: "2026-01-01T00:00:00Z",
      anonymized_at: "2026-02-01T00:00:00Z",
      requested_name: "Jane Doe",
    };

    expect(mapProfileToUser(profile)).toEqual({
      id: 42,
      profileId: "profile-uuid",
      authUserId: "auth-uuid",
      username: "Jane@Example.com",
      email: "Jane@Example.com",
      role: "admin",
      gallons: 12,
      name: "Jane",
      memberSince: "January 2024",
      waterType: "purified",
      lastTransactionAt: "2026-01-01T00:00:00Z",
      anonymizedAt: "2026-02-01T00:00:00Z",
      requestedName: "Jane Doe",
    });
  });

  it("defaults role to user for anything other than the literal 'admin'", () => {
    expect(mapProfileToUser({ role: "user", legacy_id: 1 }).role).toBe("user");
    expect(mapProfileToUser({ role: "owner", legacy_id: 1 }).role).toBe("user");
    expect(mapProfileToUser({ role: undefined, legacy_id: 1 }).role).toBe("user");
  });

  // Unknown join dates (most imported customers) are hidden, not shown as "N/A".
  it("leaves memberSince null when unknown", () => {
    expect(mapProfileToUser({ legacy_id: 1, member_since: null }).memberSince).toBeNull();
    expect(mapProfileToUser({ legacy_id: 1, member_since: "N/A" }).memberSince).toBeNull();
  });
});

describe("isActiveCustomer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts visits only: a balance alone doesn't make a customer active", () => {
    expect(isActiveCustomer({ gallons: 500, lastTransactionAt: null })).toBe(false);
    const ninetyDaysAgo = new Date("2026-03-17T00:00:00Z").toISOString();
    expect(isActiveCustomer({ gallons: 500, lastTransactionAt: ninetyDaysAgo })).toBe(false);
  });

  it("is inactive with no transaction history", () => {
    expect(isActiveCustomer({ gallons: 0, lastTransactionAt: null })).toBe(false);
  });

  it("is active if the last transaction was within the 60-day window", () => {
    const tenDaysAgo = new Date("2026-06-05T00:00:00Z").toISOString();
    expect(isActiveCustomer({ gallons: 0, lastTransactionAt: tenDaysAgo })).toBe(true);
  });

  it("is inactive once the last transaction falls outside the window", () => {
    const fiftyDaysAgo = new Date("2026-04-26T00:00:00Z").toISOString();
    expect(isActiveCustomer({ gallons: 0, lastTransactionAt: fiftyDaysAgo })).toBe(true);
    const sixtyOneDaysAgo = new Date("2026-04-15T00:00:00Z").toISOString();
    expect(isActiveCustomer({ gallons: 0, lastTransactionAt: sixtyOneDaysAgo })).toBe(false);
  });

  it("is active exactly at the 60-day boundary", () => {
    const exactlyBoundary = new Date("2026-06-15T00:00:00Z").getTime() - 60 * 24 * 60 * 60 * 1000;
    expect(isActiveCustomer({ gallons: 0, lastTransactionAt: new Date(exactlyBoundary).toISOString() })).toBe(true);
  });
});

describe("mapTransactionToNotification", () => {
  const usersByProfileId = {
    "profile-1": { id: 1, name: "Jane" },
  };

  it("maps a credit transaction and resolves the user's display name", () => {
    const notification = mapTransactionToNotification(
      {
        id: 100,
        user_profile_id: "profile-1",
        amount: 5,
        previous_balance: 10,
        new_balance: 15,
        note: "Refill",
        created_at: "2026-01-01T12:00:00Z",
      },
      usersByProfileId
    );

    expect(notification).toMatchObject({
      id: 100,
      userId: 1,
      userName: "Jane",
      amount: 5,
      previousBalance: 10,
      newBalance: 15,
      note: "Refill",
      type: "credit",
    });
  });

  it("classifies a negative amount as a debit", () => {
    const notification = mapTransactionToNotification(
      { id: 101, user_profile_id: "profile-1", amount: -3, previous_balance: 10, new_balance: 7, created_at: "2026-01-01T12:00:00Z" },
      usersByProfileId
    );
    expect(notification.type).toBe("debit");
    expect(notification.note).toBe("");
  });

  it("returns null when the transaction references a profile that isn't in the lookup", () => {
    const notification = mapTransactionToNotification(
      { id: 102, user_profile_id: "unknown-profile", amount: 1, previous_balance: 0, new_balance: 1, created_at: "2026-01-01T12:00:00Z" },
      usersByProfileId
    );
    expect(notification).toBeNull();
  });
});

describe("capNotificationsPerUser", () => {
  function notif(id, userId) {
    return { id, userId };
  }

  it("keeps at most 5 notifications per user without disturbing order", () => {
    const notifications = [
      notif(1, "a"), notif(2, "a"), notif(3, "a"), notif(4, "a"), notif(5, "a"), notif(6, "a"),
      notif(7, "b"),
    ];
    const result = capNotificationsPerUser(notifications);
    expect(result.map((n) => n.id)).toEqual([1, 2, 3, 4, 5, 7]);
  });

  it("does not drop anything when every user is under the cap", () => {
    const notifications = [notif(1, "a"), notif(2, "b"), notif(3, "a")];
    expect(capNotificationsPerUser(notifications)).toHaveLength(3);
  });
});

describe("slugify", () => {
  it("lowercases, replaces runs of non-alphanumeric characters with a single dash, and trims edge dashes", () => {
    expect(slugify("Mango Smoothie!")).toBe("mango-smoothie");
    expect(slugify("  Leading/Trailing  ")).toBe("leading-trailing");
    expect(slugify("Already-Slugged")).toBe("already-slugged");
  });

  it("coerces non-string input instead of throwing", () => {
    expect(slugify(42)).toBe("42");
  });
});


describe("biometryLabel", () => {
  it("names the specific biometry type where the app has a label for it", () => {
    expect(biometryLabel(BiometryType.faceId)).toBe("Face ID");
    expect(biometryLabel(BiometryType.touchId)).toBe("Touch ID");
    expect(biometryLabel(BiometryType.fingerprintAuthentication)).toBe("Fingerprint unlock");
    expect(biometryLabel(BiometryType.faceAuthentication)).toBe("Face unlock");
  });

  it("falls back to a generic label for none/unrecognized types", () => {
    expect(biometryLabel(BiometryType.none)).toBe("Biometric unlock");
    expect(biometryLabel(BiometryType.irisAuthentication)).toBe("Biometric unlock");
  });
});

describe("formatMemberSince", () => {
  it("shows the month and year of a member_since date", () => {
    expect(formatMemberSince("2024-03-14")).toBe("March 2024");
  });

  // Parsed as a local calendar date: the first of the month must not slip into the previous one
  // in a time zone behind UTC (Tucson is UTC-7).
  it("never shifts the first of a month into the previous month", () => {
    expect(formatMemberSince("2025-01-01")).toBe("January 2025");
  });

  it("returns null for missing or non-date values", () => {
    expect(formatMemberSince(null)).toBeNull();
    expect(formatMemberSince("N/A")).toBeNull();
    expect(formatMemberSince("March 2024")).toBeNull();
  });
});

describe("ledgerLabel", () => {
  it("names each kind of ledger entry", () => {
    expect(ledgerLabel("purchase", 10)).toBe("Bought");
    expect(ledgerLabel("fill", -5)).toBe("Filled");
    expect(ledgerLabel("correction", 50)).toBe("Correction");
    expect(ledgerLabel("forfeit", -4)).toBe("Balance forfeited");
  });

  it("falls back to the sign for an entry without a kind", () => {
    expect(ledgerLabel(null, 10)).toBe("Bought");
    expect(ledgerLabel(undefined, -5)).toBe("Filled");
  });
});
