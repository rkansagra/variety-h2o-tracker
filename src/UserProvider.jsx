import { useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { BiometricAuth, BiometryType } from "@aparajita/capacitor-biometric-auth";
import { supabase } from "./lib/supabaseClient";
import { authRedirectUrl } from "./lib/urls";
import { accountsByProfileId, capNotificationsPerUser, mapCustomerRow, mapProfileToUser, mapTransactionToNotification } from "./lib/customers";
import { biometricLockStorageKey, biometryLabel } from "./lib/biometrics";
import { UserContext } from "./userContext";

// Admin customer panel (module-level: no state, so their identity is stable for effects that
// depend on them). The database matches, filters, and sorts (admin_search_customers()),
// so only the matching customers reach the browser. Returns the rows and the total match count
// (which can exceed the rows returned).
const searchCustomers = async ({ query, filter = "all", sort = "name" }) => {
  const { data, error } = await supabase.rpc("admin_search_customers", {
    p_query: query,
    p_filter: filter,
    p_sort: sort,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  const rows = data || [];
  return { ok: true, customers: rows.map(mapCustomerRow), totalMatches: Number(rows[0]?.total_matches ?? 0) };
};

// One customer for the details panel, by customer number.
const getCustomer = async (customerId) => {
  const { data, error } = await supabase.rpc("admin_get_customer", { p_legacy_id: customerId });

  if (error) {
    return { ok: false, message: error.message };
  }

  const row = (data || [])[0];
  return row ? { ok: true, customer: mapCustomerRow(row) } : { ok: false, message: "Customer not found" };
};

// The "X active / Y total customers" line.
const fetchCustomerSummary = async () => {
  const { data, error } = await supabase.rpc("admin_customer_summary");

  if (error) {
    return { ok: false, message: error.message };
  }

  const row = (data || [])[0] || {};
  return { ok: true, total: Number(row.total_customers ?? 0), active: Number(row.active_customers ?? 0) };
};

// Admin: the customers waiting on a name fix, oldest first.
const fetchNameRequests = async () => {
  const { data, error } = await supabase.rpc("admin_name_requests");
  if (error) {
    return { ok: false, message: error.message };
  }
  return {
    ok: true,
    requests: (data || []).map((row) => ({
      profileId: row.id,
      customerId: row.legacy_id,
      name: row.name,
      requestedName: row.requested_name,
      requestedAt: row.name_requested_at,
    })),
  };
};

// Entries per page on the customer's /history screen.
const HISTORY_PAGE_SIZE = 50;

const PROFILE_COLUMNS = "id, auth_user_id, email, role, gallons, name, member_since, legacy_id, water_type, last_transaction_at, anonymized_at, primary_profile_id, requested_name";
const LEDGER_COLUMNS = "id, user_profile_id, amount, previous_balance, new_balance, note, created_at, kind, corrects_transaction_id";

// Filters a query to one customer record, or to several (a customer's linked accounts).
const forProfiles = (query, column, profileIds) => (profileIds.length === 1
  ? query.eq(column, profileIds[0])
  : query.in(column, profileIds));

// Owns auth/session state, the signed-in user's own profile and recent transactions, and exposes
// every action that talks to Supabase (including the admin's customer search). Components read
// it with useUser().

export function UserProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [notifications, setNotifications] = useState([]);
  // True when the signed-in user's recent history couldn't be loaded. Sign-in still succeeds:
  // the profile (and balance) loaded, so the app shows it and says the history is unavailable.
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  // Email of a signed-in login that no customer record matches (link_my_profile() found
  // nothing). The session is kept so "check again" works once staff save the email, and
  // UnlinkedSessionRedirect sends them to /no-account, which asks them to see staff.
  const [unlinkedAuthEmail, setUnlinkedAuthEmail] = useState(null);
  // Device-level convenience layer on top of the Supabase session above, not a separate auth
  // method -- see biometryLabel()/enableBiometricLock() below. biometricAvailable reflects the
  // device's hardware+enrollment state; biometricLockEnabled is this user's own opt-in
  // (persisted per authUserId, since the same device could see more than one account log in);
  // isBiometricLocked is the moment-to-moment "show the lock screen right now" flag.
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometryType, setBiometryType] = useState(BiometryType.none);
  const [biometricLockEnabled, setBiometricLockEnabled] = useState(false);
  const [isBiometricLocked, setIsBiometricLocked] = useState(false);
  // Which signed-in user the two biometric-lock flags above were last loaded for (null when
  // signed out), so they can be reloaded during render the moment that user changes.
  const [biometricLockUserId, setBiometricLockUserId] = useState(null);

  const refreshFromSupabase = async (authUserId = null) => {
    // One pass; after link_my_profile() links a record it runs once more (linkAttempted) to load
    // that record and its history.
    const sync = async (linkAttempted) => {
      try {
        // Signed out: RLS would refuse the reads below (a 401 in the console on every visit), so
        // just clear what a previous user left behind.
        if (!authUserId) {
          const { data: sessionData } = await supabase.auth.getSession();
          if (!sessionData.session) {
            setNotifications([]);
            setUnlinkedAuthEmail(null);
            setCurrentUser(null);
            return true;
          }
        }

        let resolvedAuthUserId = authUserId;
        const { data: authData } = await supabase.auth.getUser();
        if (!resolvedAuthUserId) {
          resolvedAuthUserId = authData.user?.id || null;
        }
        const authEmail = authData.user?.email?.toLowerCase() || null;

        if (!resolvedAuthUserId) {
          setNotifications([]);
          setUnlinkedAuthEmail(null);
          setCurrentUser(null);
          return true;
        }

        // Only the signed-in user's own record. (The admin's customer list comes from
        // searchCustomers(), so no browser ever holds every customer.)
        const { data: profiles, error: profilesError } = await supabase
          .from("profiles")
          .select(PROFILE_COLUMNS)
          .eq("auth_user_id", resolvedAuthUserId);

        if (profilesError) {
          throw profilesError;
        }

        const matchedUser = (profiles || []).map(mapProfileToUser)
          .find((user) => user.authUserId === resolvedAuthUserId) || null;

        if (!matchedUser && !linkAttempted) {
          // First sign-in (emailed code or Google): the database links this login to the customer
          // record staff saved its email on, if the email is confirmed and the login has no
          // password. The browser never picks the record. Reload once to pick up the link.
          const { data: linked, error: linkError } = await supabase.rpc("link_my_profile");
          if (linkError) {
            throw linkError;
          }
          if (linked?.id) {
            return sync(true);
          }
        }

        if (!matchedUser) {
          // Signed in, but no customer record has this email. Keep the session and flag it so
          // UnlinkedSessionRedirect shows /no-account ("ask us at the counter") instead of a
          // blank signed-out app.
          setNotifications([]);
          setUnlinkedAuthEmail(authEmail || "your account");
          setCurrentUser(null);
          return true;
        }

        // A customer's other accounts linked to this one (one per water type, say), each with its
        // own number and balance. RLS already limits the read to accounts linked to this login.
        let linkedAccounts = [];
        if (matchedUser.role !== "admin") {
          const { data: linkedRows, error: linkedError } = await supabase
            .from("profiles")
            .select(PROFILE_COLUMNS)
            .eq("primary_profile_id", matchedUser.profileId)
            .order("legacy_id", { ascending: true });
          if (linkedError) {
            throw linkedError;
          }
          linkedAccounts = (linkedRows || [])
            .filter((row) => row.primary_profile_id === matchedUser.profileId)
            .map(mapProfileToUser);
        }
        const accounts = [matchedUser, ...linkedAccounts];
        const signedInUser = { ...matchedUser, accounts };

        // Their 5 most recent ledger entries across their accounts (the Home tab's history).
        const { data: transactions, error: transactionsError } = await forProfiles(
          supabase.from("gallon_transactions").select(LEDGER_COLUMNS),
          "user_profile_id",
          accounts.map((account) => account.profileId),
        )
          .order("created_at", { ascending: false })
          .limit(5);

        // A failed history read mustn't sign the user out of their own account (it did, briefly,
        // when the app asked for columns a database migration hadn't added yet).
        if (transactionsError) {
          console.warn("Couldn't load recent history:", transactionsError);
          setNotifications([]);
          setHistoryUnavailable(true);
        } else {
          setHistoryUnavailable(false);
          setNotifications(capNotificationsPerUser(
          (transactions || [])
              .map((transaction) => mapTransactionToNotification(transaction, accountsByProfileId(accounts)))
              .filter(Boolean)
          ));
        }

        setUnlinkedAuthEmail(null);
        setCurrentUser(signedInUser);
        return true;
      } catch (err) {
        console.warn("Supabase sync failed, keeping local cache:", err);
        return false;
      }
    };
    return sync(false);
  };

  useEffect(() => {
    let isActive = true;

    const init = async () => {
      setIsLoading(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const authUserId = sessionData.session?.user?.id || null;
      const synced = await refreshFromSupabase(authUserId);
      if (!synced && !authUserId) {
        setCurrentUser(null);
      }
      if (isActive) {
        setIsLoading(false);
      }
    };

    void init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isActive) {
        return;
      }

      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      }
      if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
      }

      const authUserId = session?.user?.id || null;
      void refreshFromSupabase(authUserId);
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, []);

  // Keeps an already-open app in sync when an admin adjusts this user's balance from
  // another device/session -- without this, the balance and history only refresh on
  // mount, login, or an auth token event. RLS scopes both subscriptions to this user's
  // own rows (their own record and any linked accounts), so Realtime can't leak another
  // customer's changes here.
  const accountProfileIds = (currentUser?.accounts || (currentUser ? [currentUser] : []))
    .map((account) => account.profileId)
    .join(",");
  useEffect(() => {
    if (!accountProfileIds) {
      return;
    }
    const profileIds = accountProfileIds.split(",");
    const filterFor = (column) => (profileIds.length === 1
      ? `${column}=eq.${profileIds[0]}`
      : `${column}=in.(${profileIds.join(",")})`);

    const handleProfileUpdate = (payload) => {
      const updated = payload.new;
      const applyTo = (account) => (account.profileId === updated.id
        ? { ...account, gallons: updated.gallons, lastTransactionAt: updated.last_transaction_at }
        : account);
      setCurrentUser((prev) => {
        if (!prev || !profileIds.includes(updated.id)) {
          return prev;
        }
        const next = applyTo(prev);
        return prev.accounts ? { ...next, accounts: prev.accounts.map(applyTo) } : next;
      });
    };

    const handleNewTransaction = (payload) => {
      const notification = mapTransactionToNotification(payload.new, accountsByProfileId(
        currentUser.accounts || [currentUser],
      ));
      if (!notification) {
        return;
      }
      setNotifications((prev) => capNotificationsPerUser([
        notification,
        ...prev.filter((n) => n.id !== notification.id),
      ]));
    };

    const channel = supabase
      .channel(`profile-balance-${profileIds[0]}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "profiles",
        filter: filterFor("id"),
      }, handleProfileUpdate)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "gallon_transactions",
        filter: filterFor("user_profile_id"),
      }, handleNewTransaction)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // currentUser is read only for the accounts' numbers and names, which change with the ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountProfileIds]);

  // Checked once per app launch: whether this device's hardware supports biometry and the
  // user has enrolled in it. Never touched on web -- the plugin's web shim always reports
  // unavailable anyway, but skipping the call there avoids depending on that fallback.
  useEffect(() => {
    if (Capacitor.getPlatform() === "web") {
      return;
    }

    let isActive = true;
    BiometricAuth.checkBiometry()
      .then((result) => {
        if (isActive) {
          setBiometricAvailable(result.isAvailable);
          setBiometryType(result.biometryType);
        }
      })
      .catch(() => {
        if (isActive) {
          setBiometricAvailable(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, []);

  // Reads this user's own opt-in the moment they become signed in (covers both a fresh login
  // and the session Supabase auto-restores on cold start), and locks immediately if they'd
  // previously turned it on. Logging out clears both -- there's nothing to lock when signed out.
  // Done during render rather than in an effect so the lock is already in place on the very
  // first render for that user, instead of the app flashing on screen for one frame first.
  const authUserId = currentUser?.authUserId ?? null;
  if (authUserId !== biometricLockUserId) {
    const enabled = authUserId !== null
      && localStorage.getItem(biometricLockStorageKey(authUserId)) === "1";
    setBiometricLockUserId(authUserId);
    setBiometricLockEnabled(enabled);
    setIsBiometricLocked(enabled);
  }

  // Re-locks every time the app comes back from the background (app switcher, home screen, screen
  // off), not just at cold start, like a banking app. Only after a real trip to the background:
  // Android reports isActive true on every resume, including when the fingerprint prompt (its own
  // see-through screen) closes, so locking on that alone undid every unlock. Capacitor reports
  // isActive false only once the app is fully hidden, which the prompt never causes. The lock
  // goes on when the app returns, not when it leaves, so the lock screen's prompt opens in front.
  useEffect(() => {
    if (Capacitor.getPlatform() === "web" || !biometricLockEnabled) {
      return;
    }

    let wentToBackground = false;
    const listenerPromise = CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      if (!isActive) {
        wentToBackground = true;
      } else if (wentToBackground) {
        wentToBackground = false;
        setIsBiometricLocked(true);
      }
    });

    return () => {
      void listenerPromise.then((listener) => listener.remove());
    };
  }, [biometricLockEnabled]);

  // Staff sign-in (email + password). Customers use
  // sendSignInCode()/verifySignInCode(); a password login is never auto-linked to a record.
  const login = async (email, password) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const { data: signInData, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (error) {
      return error.message;
    }

    const signedInUserId = signInData.user?.id || null;
    if (signedInUserId) {
      const { data: linkedProfile, error: profileError } = await supabase
        .from("profiles")
        .select("id")
        .eq("auth_user_id", signedInUserId)
        .maybeSingle();

      if (profileError) {
        return profileError.message;
      }

      if (!linkedProfile) {
        await supabase.auth.signOut();
        return "No VH2O profile is linked to this account yet. Ask admin to complete setup.";
      }
    }

    await refreshFromSupabase();
    return true;
  };

  // Customer sign-in, step 1: email a 6-digit code. shouldCreateUser is on because a customer's
  // first sign-in creates their login; link_my_profile() then decides whether it gets a record.
  const sendSignInCode = async (email) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail.includes("@")) {
      return "Enter a valid email";
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail,
      options: { shouldCreateUser: true },
    });
    return error ? error.message : true;
  };

  // Customer sign-in, step 2: check the code. Success signs them in; refreshFromSupabase() links
  // the record (or flags unlinkedAuthEmail for the "see staff" screen).
  const verifySignInCode = async (email, code) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const token = String(code || "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(token)) {
      return "Enter the 6-digit code from the email";
    }

    const { data, error } = await supabase.auth.verifyOtp({ email: normalizedEmail, token, type: "email" });
    if (error) {
      return error.message;
    }

    await refreshFromSupabase(data.user?.id || null);
    return true;
  };

  // "Check again" on the no-account screen, after staff saved this login's email on a record.
  // Returns whether the login is now linked.
  const recheckAccount = async () => {
    const { data: linked, error } = await supabase.rpc("link_my_profile");
    if (error || !linked?.id) {
      return false;
    }
    await refreshFromSupabase();
    return true;
  };

  // Kicks off the redirect to Google; there's nothing to check synchronously here since the
  // browser navigates away. The returning session is picked up by onAuthStateChange, which
  // runs refreshFromSupabase() the same as any other sign-in (see the matchedUser/
  // unlinkedAuthEmail handling there for a Google account with no linked VH2O profile yet).
  const loginWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: authRedirectUrl(),
      },
    });

    if (error) {
      return error.message;
    }

    return true;
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setIsPasswordRecovery(false);
    setUnlinkedAuthEmail(null);
    setCurrentUser(null);
  };

  // Requires a successful biometric check before turning the preference on, so a user can't
  // enable a lock they then can't get back past (e.g. accidentally tapping through a device
  // that isn't actually theirs, or one where enrollment silently failed).
  const enableBiometricLock = async () => {
    if (!biometricAvailable || !currentUser?.authUserId) {
      return "Biometric authentication isn't available on this device.";
    }

    try {
      await BiometricAuth.authenticate({
        reason: `Confirm to turn on ${biometryLabel(biometryType)}`,
        allowDeviceCredential: true,
      });
    } catch (err) {
      return err?.message || "Unable to verify biometrics";
    }

    localStorage.setItem(biometricLockStorageKey(currentUser.authUserId), "1");
    setBiometricLockEnabled(true);
    return true;
  };

  const disableBiometricLock = () => {
    if (currentUser?.authUserId) {
      localStorage.removeItem(biometricLockStorageKey(currentUser.authUserId));
    }
    setBiometricLockEnabled(false);
    setIsBiometricLocked(false);
  };

  const unlockWithBiometrics = async () => {
    try {
      await BiometricAuth.authenticate({
        reason: `Unlock with ${biometryLabel(biometryType)}`,
        allowDeviceCredential: true,
      });
    } catch (err) {
      return err?.message || "Unable to verify biometrics";
    }

    setIsBiometricLocked(false);
    return true;
  };

  const requestPasswordReset = async (email) => {
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!normalizedEmail.includes("@")) {
      return "Enter a valid email";
    }

    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: authRedirectUrl(),
    });

    if (error) {
      return error.message;
    }

    return true;
  };

  const completePasswordReset = async (newPassword, confirmPassword) => {
    if (newPassword !== confirmPassword) {
      return "Passwords do not match";
    }

    if (!newPassword || newPassword.length < 6) {
      return "Password must be at least 6 characters";
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return error.message;
    }

    setIsPasswordRecovery(false);
    await supabase.auth.signOut();
    return true;
  };

  // The only way a customer's balance can change. Delegates to the admin_adjust_gallons()
  // Postgres function, which re-checks admin status, locks the row, rejects a negative
  // result, and writes the profile update + transaction row atomically in one DB transaction.
  const adjustGallons = async (profileId, amount, note = "") => {
    const { data, error } = await supabase.rpc("admin_adjust_gallons", {
      target_profile_id: profileId,
      delta: amount,
      note: note || null,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    // The entry just written, so the counter screen's Undo can correct exactly it.
    // admin_adjust_gallons() returns the profile, not the entry, so look up this admin's newest
    // entry for that customer and amount. If the lookup fails the change still stands; only Undo
    // is unavailable (the entry can still be corrected from Full history).
    const { data: written } = await supabase
      .from("gallon_transactions")
      .select("id")
      .eq("user_profile_id", profileId)
      .eq("actor_profile_id", currentUser?.profileId)
      .eq("amount", amount)
      .order("id", { ascending: false })
      .limit(1);

    return { ok: true, newBalance: data.gallons, transactionId: written?.[0]?.id ?? null };
  };

  // The signed-in customer's own history for /history, newest first, a page at a time. RLS
  // limits the rows to their own. `before` is the last id already shown; `hasMore` says whether
  // to offer another page.
  // `accountId` (a customer number) narrows it to one of a customer's linked accounts.
  const fetchMyHistory = async ({ before = null, accountId = null } = {}) => {
    if (!currentUser?.profileId) {
      return { ok: false, message: "Not signed in" };
    }
    const accounts = currentUser.accounts || [currentUser];
    const shown = accountId == null ? accounts : accounts.filter((account) => account.id === accountId);
    if (shown.length === 0) {
      return { ok: false, message: "That account isn't yours" };
    }
    let query = forProfiles(
      supabase.from("gallon_transactions").select(LEDGER_COLUMNS),
      "user_profile_id",
      shown.map((account) => account.profileId),
    )
      .order("id", { ascending: false })
      .limit(HISTORY_PAGE_SIZE + 1);
    if (before != null) {
      query = query.lt("id", before);
    }
    const { data, error } = await query;
    if (error) {
      return { ok: false, message: error.message };
    }
    const rows = data || [];
    const owners = accountsByProfileId(accounts);
    return {
      ok: true,
      entries: rows.slice(0, HISTORY_PAGE_SIZE).map((row) => mapTransactionToNotification(row, owners)),
      hasMore: rows.length > HISTORY_PAGE_SIZE,
    };
  };

  // The signed-in customer's own totals for one year's recap card (ROADMAP item Q).
  // my_season_stats() counts only the caller's own record and the accounts linked to it, so this
  // can't return anyone else's.
  // `start` and `end` are store-local days ("YYYY-MM-DD").
  const fetchMyRecapStats = async ({ start, end }) => {
    if (!currentUser?.profileId || currentUser.role === "admin") {
      return { ok: false, message: "Not signed in" };
    }
    const { data, error } = await supabase.rpc("my_season_stats", { p_start: start, p_end: end });
    if (error) {
      return { ok: false, message: error.message };
    }
    const row = (Array.isArray(data) ? data[0] : data) || {};
    return {
      ok: true,
      stats: {
        gallonsFilled: Number(row.gallons_filled || 0),
        visits: Number(row.visits || 0),
        bottlesAvoided: Number(row.bottles_avoided || 0),
        favoriteWeekday: row.favorite_weekday || null,
        firstVisit: row.first_visit || null,
        lastVisit: row.last_visit || null,
        customerSince: row.customer_since || null,
      },
    };
  };

  const fetchUserHistory = async (profileId) => {
    const { data, error } = await supabase
      .from("gallon_transactions")
      .select("id, amount, previous_balance, new_balance, note, created_at, kind, corrects_transaction_id")
      .eq("user_profile_id", profileId)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error) {
      return { ok: false, message: error.message };
    }

    return {
      ok: true,
      transactions: (data || []).map((transaction) => ({
        id: transaction.id,
        amount: transaction.amount,
        previousBalance: transaction.previous_balance,
        newBalance: transaction.new_balance,
        note: transaction.note || "",
        timestamp: transaction.created_at,
        displayTime: new Date(transaction.created_at).toLocaleString(),
        type: transaction.amount > 0 ? "credit" : "debit",
        kind: transaction.kind || null,
        correctsTransactionId: transaction.corrects_transaction_id ?? null,
      })),
    };
  };

  // Admin: reverses one mistaken purchase or fill. admin_correct_transaction() writes a linked
  // 'correction' entry with the note, adjusts the balance, and refuses to go below zero or to
  // correct an entry twice.
  const correctTransaction = async (transactionId, note) => {
    const { error } = await supabase.rpc("admin_correct_transaction", {
      p_transaction_id: transactionId,
      p_note: note,
    });

    if (error) {
      return { ok: false, message: error.message };
    }
    return { ok: true };
  };

  // Admin: emails a customer with no login yet how to sign in (the welcome-email Edge Function,
  // ROADMAP item W), after staff add them or save an imported customer's email. The function reads
  // the address from the record itself. Returns whether it went out; the save stands either way,
  // and staff tell the customer in person when it didn't.
  const sendWelcomeEmail = async (customerNumber) => {
    const { error } = await supabase.functions.invoke("welcome-email", {
      body: { customerNumber },
    });
    return !error;
  };

  // Admin: adds a customer record (name and email, both required). The database assigns the
  // customer number, and the customer can sign in with a code sent to that email right away.
  const addCustomer = async (name, email) => {
    const { data, error } = await supabase.rpc("admin_add_customer", {
      p_name: name,
      p_email: email,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    return { ok: true, customerId: data.legacy_id, welcomeEmailSent: await sendWelcomeEmail(data.legacy_id) };
  };

  // Admin: saves the email on a customer record with no login yet (e.g. an imported customer).
  // Signing in with a code sent to that email then links the customer's login to it. Then the
  // welcome email goes to that address, as for a new customer (a corrected address gets its own).
  const setCustomerEmail = async (profileId, email) => {
    const { data, error } = await supabase.rpc("admin_set_customer_email", {
      target_profile_id: profileId,
      p_email: email,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    return { ok: true, welcomeEmailSent: await sendWelcomeEmail(data.legacy_id) };
  };

  // Admin: links another of a customer's accounts (by customer number) to this one, so this
  // account's login sees both. admin_link_customer() refuses an account with its own email or
  // login, or one already linked elsewhere.
  const linkCustomerAccount = async (profileId, linkedCustomerId) => {
    const { error } = await supabase.rpc("admin_link_customer", {
      p_primary_profile_id: profileId,
      p_linked_legacy_id: linkedCustomerId,
    });
    return error ? { ok: false, message: error.message } : { ok: true };
  };

  // Admin: unlinks an account (by customer number) from its main account. Its balance and history
  // stay with it.
  const unlinkCustomerAccount = async (customerId) => {
    const { error } = await supabase.rpc("admin_unlink_customer", { p_legacy_id: customerId });
    return error ? { ok: false, message: error.message } : { ok: true };
  };

  // Customer: asks staff to fix the name on their record (a blank name cancels the request). The
  // name itself changes only when staff approve it.
  const requestNameChange = async (name) => {
    const { data, error } = await supabase.rpc("request_my_name_change", { p_name: name });
    if (error) {
      return { ok: false, message: error.message };
    }
    const requestedName = data?.requested_name || null;
    setCurrentUser((prev) => (prev ? { ...prev, requestedName } : prev));
    return { ok: true, requestedName };
  };

  // Admin: renames one customer record (and clears any pending request on it).
  const setCustomerName = async (profileId, name) => {
    const { error } = await supabase.rpc("admin_set_customer_name", { target_profile_id: profileId, p_name: name });
    return error ? { ok: false, message: error.message } : { ok: true };
  };

  // Admin: approves (renames the record and its linked accounts) or rejects a name request.
  const reviewNameRequest = async (profileId, approve) => {
    const { error } = await supabase.rpc("admin_review_name_request", { target_profile_id: profileId, p_approve: approve });
    return error ? { ok: false, message: error.message } : { ok: true };
  };

  // Honors an account-deletion request (/delete-account/). The admin_anonymize_customer()
  // RPC clears the customer's personal details, deletes their login, and forfeits any balance,
  // but keeps the row and its transactions, which are kept for 3 years.
  const anonymizeCustomer = async (profileId) => {
    const { error } = await supabase.rpc("admin_anonymize_customer", {
      target_profile_id: profileId,
    });

    if (error) {
      return { ok: false, message: error.message };
    }

    return { ok: true };
  };

  // "Ask the ledger" (admin only): the admin-assistant Edge Function answers from read-only
  // database tools and reports each tool it called. `history` is earlier { question, answer }
  // turns, so follow-ups like "and last week?" work.
  const askAssistant = async (question, history = []) => {
    const { data, error } = await supabase.functions.invoke("admin-assistant", {
      body: { question, history },
    });

    if (error) {
      // An HTTP error from the function carries its JSON body ({ error }) in error.context.
      let message = "The assistant isn't available right now. Try again later.";
      try {
        const body = await error.context?.json();
        if (body?.error) message = body.error;
      } catch {
        // Not JSON (e.g. a network failure): keep the generic message.
      }
      return { ok: false, message };
    }

    return { ok: true, answer: data.answer, toolCalls: data.toolCalls || [] };
  };

  const updateWaterType = async (profileId, waterType) => {
    const { error } = await supabase
      .from("profiles")
      .update({ water_type: waterType })
      .eq("id", profileId);

    if (error) {
      return { ok: false, message: error.message };
    }

    return { ok: true };
  };

  return (
    <UserContext.Provider
      value={{
        currentUser,
        login,
        loginWithGoogle,
        sendSignInCode,
        verifySignInCode,
        recheckAccount,
        logout,
        adjustGallons,
        fetchUserHistory,
        fetchMyHistory,
        fetchMyRecapStats,
        correctTransaction,
        setCustomerEmail,
        linkCustomerAccount,
        unlinkCustomerAccount,
        requestNameChange,
        setCustomerName,
        fetchNameRequests,
        reviewNameRequest,
        anonymizeCustomer,
        askAssistant,
        updateWaterType,
        notifications,
        historyUnavailable,
        addCustomer,
        searchCustomers,
        getCustomer,
        fetchCustomerSummary,
        isPasswordRecovery,
        requestPasswordReset,
        completePasswordReset,
        isLoading,
        unlinkedAuthEmail,
        biometricAvailable,
        biometryType,
        biometricLockEnabled,
        isBiometricLocked,
        enableBiometricLock,
        disableBiometricLock,
        unlockWithBiometrics,
      }}
    >
      {children}
    </UserContext.Provider>
  );
}
