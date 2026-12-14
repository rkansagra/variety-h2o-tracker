# Supabase setup

This document is the main local setup guide for the app. It covers the Supabase configuration the app expects to run correctly.

Customers sign in with an emailed 6-digit code (Supabase email OTP) or Google; staff sign in with
email + password. Postgres is the source of truth for customers,
gallon balances, and transactions.

## Before you begin

If you are new to the repo, start with `README.md` (what the app is and why it's built this way)
and `docs/DEVELOPMENT.md` (where the code lives and how it's tested).

## 1) Add environment variables

Create `.env` from `.env.example` and set:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_SENTRY_DSN` (optional): turns on error reporting (`src/lib/errorReporting.js`) in
  production builds. Create a free Sentry project (platform: React), copy its DSN, and set it in
  Netlify's environment variables and in the `.env` used for Android release builds. In the
  Sentry project's settings, keep "Data Scrubber" on and turn on "Prevent Storing of IP
  Addresses". The app also strips names, emails, and URL query strings before sending. Leave it
  unset to send nothing.
- `SENTRY_AUTH_TOKEN` (optional, Netlify only, marked secret, Production context): lets the build
  upload source maps so Sentry shows readable stack traces (`vite.config.js`). Create it in Sentry
  under Settings > Developer Settings > Organization Tokens. The build deletes the maps after
  uploading, so they're never served. Without it, the build makes no source maps; a bad token
  only logs an error, it doesn't fail the deploy.

## 2) Create database schema

1. Open your Supabase project's SQL Editor.
2. Run `supabase/schema.sql` in full.
3. This creates `profiles`, `gallon_transactions`, row-level security policies, and the
   `admin_adjust_gallons(...)` function that the app uses for every credit/debit. The script is
   idempotent and safe to re-run.
4. Run `supabase/seed/menu.sql` once to load the menu, prices, and store info. It adds categories
   and store info only if missing, and items only while the item table is empty, so re-running it
   never overwrites the admin's edits. After that the admin edits everything but the categories at
   Admin -> Edit menu & hours; each edit is logged in `menu_changes` (who, when, before and after).

## 3) Auth configuration

In Supabase Dashboard → Authentication:

- **Email provider on, "Confirm email" ON. Never turn it off.** Code sign-ins confirm the email
  themselves. With it off, a password sign-up made straight through the API would count as
  confirmed without anyone proving they own the address, and `link_my_profile()` would link it to
  that customer's record. (It can't refuse logins with a password: Supabase gives every
  emailed-code sign-up a random one.)
- **Custom SMTP (required for customers).** Supabase's built-in sender only emails members of the
  project's team, at a few messages an hour. This project uses Resend (free tier):
  1. In Resend, add the domain (e.g. `varietyh2o.com`) and add the records it lists wherever
     the domain's DNS lives (WordPress.com here): a DKIM TXT at `resend._domainkey`, CNAMEs at
     `send` and `rsend`, and a DMARC TXT at `_dmarc` (`v=DMARC1; p=none;`). Leave the existing MX
     (mailbox) records alone. Turn off click/open tracking, which rewrites links.
     Then create a sending-only API key limited to the domain; it's the SMTP password below.
  2. Authentication → SMTP Settings: enable custom SMTP with host `smtp.resend.com`, port `465`,
     username `resend`, the API key as the password; sender `no-reply@varietyh2o.com`, name
     "Variety H2O + Ice Cream".
  3. Authentication → Rate Limits: raise the email limit (custom SMTP starts at 30 an hour).
- **Email templates (Authentication → Email Templates)** must send the code, not just a link.
  Put `{{ .Token }}` in both **Magic Link** (returning customers) and **Confirm signup** (a
  customer's very first sign-in), with no link: some mail scanners open links automatically,
  which would use up the code. **Email OTP Length** must be 6 (the app accepts only 6 digits).
  For example:

  ```html
  <h2>Your Variety H2O sign-in code</h2>
  <p>Enter this code in the app: <strong>{{ .Token }}</strong></p>
  <p>It expires in an hour. If you didn't ask for it, you can ignore this email.</p>
  ```
- **Redirect allow-list** (used by Google sign-in and the staff password reset): add the app's
  login URL(s), for example `http://localhost:5173/login` and `https://your-domain.com/login`.

## 4) Admin bootstrap

1. In Dashboard → Authentication → Users, create your own admin user (email + password).
2. Copy that user's UUID.
3. In the SQL Editor, run (replace the placeholder values with your real UUID and email):

```sql
insert into public.profiles (auth_user_id, email, role, gallons, name, member_since, legacy_id)
values ('PASTE-YOUR-ADMIN-AUTH-UUID-HERE', 'you@example.com', 'admin', 0, 'Your Name', null, 1)
on conflict (email) do update
set role = excluded.role,
    name = excluded.name,
    legacy_id = excluded.legacy_id;
```

4. Log into the app with "Staff sign-in" and that email/password; you land as admin.
   - **No authenticator step.** Admin MFA (PR #37) was removed on 2026-11-24 by the owners'
     choice, so use a long, unique password kept in a password manager.

## 5) App behavior notes

- **Customers** sign in with an emailed 6-digit code (`signInWithOtp` + `verifyOtp`), or Google on
  the website. There are no customer passwords.
- **Staff** use "Staff sign-in" on the login screen: email + password.
  "Forgot password?" there uses `supabase.auth.resetPasswordForEmail(...)`; the recovery link
  returns to `/login`, where the app shows in-place new-password fields on `PASSWORD_RECOVERY`.
- All gallon credits/debits go through a single Postgres function (`admin_adjust_gallons`) that is
  admin-only, atomic (locks the row, so concurrent actions can't race each other or leave a balance
  change without a matching transaction record), and rejects any debit that would take a balance
  below zero. There is no other way to change a balance — regular customers cannot update their own
  `gallons` value even by calling the Supabase API directly (no RLS policy permits it).
- Every credit/debit can include an optional note, and requires a confirmation step in the UI before
  it's applied. Each ledger entry has a `kind` (purchase, fill, correction, forfeit).
- A mistaken entry is never edited: "Correct a mistake…" in the customer's full history calls
  `admin_correct_transaction(...)`, which writes a linked `correction` entry with a required note
  (once per entry, never below zero, not counted as a visit).
- The customer's own Home tab shows their 5 most recent transactions; admin can open a customer's
  full transaction history from the customer panel for reconciliation or disputes.
- The quarterly recap card (`/recap`, ROADMAP item Q) gets its numbers from `my_season_stats(start,
  end)`: `STABLE`, `SECURITY INVOKER`, and limited to the caller's own customer record (the admin
  gets zeros), counting visits the same way as the assistant. It returns totals only, never a
  name, email, customer number, or balance.
- There is no localStorage fallback for customers/balances/transactions — if Supabase is unreachable,
  the app shows no data rather than risking stale or fabricated numbers.

## 6) Adding customers and linking their logins

Customer records come from staff, never from sign-up:

1. **Add customer** (customer panel on Home): a name and an email, both required (every customer
   sets up their own sign-in with their email). It calls
   `admin_add_customer(...)`, which assigns the next customer number from
   `profiles_legacy_id_seq` with a 0 balance. The app then calls the `welcome-email` Edge
   Function, which emails the customer how to sign in (section 8a). Imported customers already
   have records.
2. **Imported customers** (no email yet) get theirs at the counter: the "Email for app sign-in"
   field on a customer with no login. It calls `admin_set_customer_email(...)`, which keeps emails
   lowercase and unique; an email can be corrected but not cleared. Each save also sends the
   welcome email (section 8a).
3. The customer signs in with a code sent to that email (or Google with that address). On the first
   sign-in the app calls `link_my_profile()`, which links the login to the one unlinked customer
   record with that email, only if the email is confirmed. It never links an admin or deleted
   record.
4. Someone whose email isn't on any record lands on `/no-account`, which asks them to have staff
   add it and offers **Check again**.

The browser never writes `auth_user_id`: signed-in users have no INSERT on `profiles` and can
UPDATE only `water_type` (admins, through RLS). `profiles.auth_user_id` references `auth.users`
with `on delete set null`, so deleting a login unlinks its record.

## 7) Water type and active/inactive status

- `profiles.water_type` (`purified` / `remineralized` / `alkaline` / null) is informational only —
  shown in Manage Users and on the customer's own tracker — so staff can see at a glance what to
  charge at the register. It has no effect on gallons math; pricing/tiers are handled by staff.
- Active/Inactive is never stored — the app computes it live: active means `last_transaction_at`
  within the last 60 days. Visits only: a balance alone doesn't count, which matches the assistant.
  `last_transaction_at` is set only by `admin_adjust_gallons(...)`, never by editing water type or
  an email, so it always reflects real purchase activity.

## 8) "Ask the ledger" assistant (admin only)

Admins can ask plain-language questions about customers, balances, and visits from the Home tab.
The pieces:

- **Read-only tools**: the `assistant_*` functions in `schema.sql`. They're `STABLE`, so they can't
  write, and `SECURITY INVOKER`, so they run under the caller's RLS. Each one refuses anyone who
  isn't an admin. They never return email addresses.
- **Test accounts**: a profile with `test_account = true`, such as the Play reviewer's login, is
  left out of every tool, so its made-up gallons and visits never show up in an answer. The admin
  screens still list it. No signed-in user can set the flag; set it in the SQL editor:
  `update public.profiles set test_account = true where legacy_id = <customer number>;`
- **Edge Function** `supabase/functions/admin-assistant/`: checks the caller is an admin, then runs
  Claude with only those tools (`assistant.ts`). It calls the database with the caller's own login
  over read-only GET requests, never with the service-role key. It logs tool names, token counts,
  and timing to the function logs, but no questions, arguments, or results.
- **UI**: `src/admin/AssistantPanel.jsx`, through `askAssistant()` in `UserProvider.jsx`.

To set it up on a project:

1. Run `schema.sql` (it includes the tools).
2. Add the Edge Function secret `ANTHROPIC_API_KEY` (Dashboard -> Edge Functions -> Secrets).
   Optionally set `ASSISTANT_MODEL` (default `claude-sonnet-5-5`).
3. Deploy: `supabase functions deploy admin-assistant` (JWT verification stays on).

Without the API key the function answers "The assistant isn't set up yet (no API key)".

Before changing the system prompt, the tools, or `ASSISTANT_MODEL`, run the evals
(`npm run eval:assistant`, see `docs/DEVELOPMENT.md`). They need no Supabase project.

## 8a) Welcome email

When staff add a customer, or save the email of an imported customer, the app calls the Edge
Function `supabase/functions/welcome-email/` with the customer number. It tells the customer
their number and how to sign in (go to varietyh2o.com/login, enter that email, type the 6-digit
code). Staff see on the customer's card whether it went out; if not, the save still stands and
staff explain sign-in in person.

- **Runs as the caller**, like the assistant: `admin_get_customer()` refuses anyone who isn't an
  admin, and the address comes from that record, never from the request, so the function can't
  email an address that isn't a customer's. Customers who can already sign in, deleted ones, and
  ones with no email get nothing. No service-role key.
- **Sends through Resend's HTTP API** (not the SMTP that Auth uses) with an idempotency key per
  customer and address (the address hashed), so a retry within 24 hours doesn't send twice but a
  corrected address gets its own email. Logs carry the outcome only, never a
  name or an address.
- **Copy and sender** are in `welcome.ts` (unit-tested in `welcome.test.ts`); the footer's
  address and phone come from `store_info`.

To set it up on a project:

1. In Resend, create an API key with **Sending access** limited to the domain (a separate key from
   the SMTP one, so either can be revoked alone).
2. Add the Edge Function secret `RESEND_API_KEY` (Dashboard -> Edge Functions -> Secrets).
   Optionally set `WELCOME_FROM` (default `Variety H2O + Ice Cream <no-reply@varietyh2o.com>`).
3. Deploy: `supabase functions deploy welcome-email` (JWT verification stays on).

Without the key the function answers 503 and staff see "the welcome email didn't go out".

## 9) Nightly backups

The free plan has no backups, so a GitHub Action dumps the app's tables every night as
`backup_reader`, a read-only login that `schema.sql` creates without a password. Setup (an age
key pair, the login's password, and one GitHub secret) and the restore steps are in
[docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md).

## 10) Auth history and future plans

Customer/admin auth briefly switched to phone number + password (to avoid email friction and set
up future SMS features), then was reverted back to email + password, and in 2026-11 customers
moved to emailed codes (ROADMAP item G; claim codes were retired). The standing plan:

- **Email stays the primary login method** (codes for customers, password for staff). No phone number field, no SMS provider.
- **Notifications move in-app instead of SMS.** Any future rewards/spend-threshold reminders (e.g.
  "you're close to your next reward") should be built as in-app notifications the customer sees
  when they open the app -- not text messages. This avoids the SMS provider cost/complexity
  entirely (Twilio A2P 10DLC registration, per-message fees, etc. -- see prior session's cost
  research if you want the numbers) while still reaching the customer.
- **OAuth/social login is additive to email; Google is implemented app-side.** `loginWithGoogle()`
  in `src/UserProvider.jsx` calls `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo:
  authRedirectUrl() } })`, and the Login page has a "Continue with Google" button that triggers it.
  The button is **web/PWA only** -- it's hidden in the Capacitor native app, because Google rejects
  OAuth inside embedded webviews (`Error 403: disallowed_useragent`).
  - `authRedirectUrl()` is also used for password-reset and sign-up confirmation emails. It returns
    `<current origin>/login` on the web and `https://varietyh2o.com/login` in the native app, whose
    own origin (`https://localhost`) no browser can reach. Supabase's Redirect URLs allow list has
    `https://varietyh2o.com/login`, `https://deploy-preview-*--papaya-ganache-217e68.netlify.app/login`
    and `http://localhost:5173/login`; the Site URL is `https://varietyh2o.com`.
  The redirect-back is handled automatically -- `supabaseClient.js` already has
  `detectSessionInUrl: true`, so the returning session flows through the existing
  `onAuthStateChange` → `refreshFromSupabase()` path the same as any other sign-in.
  - **This app-code half is only useful once the Supabase/Google Cloud half is configured**,
    which is dashboard/console work this file can't do for you:
    1. Google Cloud Console: create an OAuth client (Web application type). Authorized redirect
       URI is your Supabase project's callback, e.g. `https://<project-ref>.supabase.co/auth/v1/callback`.
    2. Supabase Dashboard → Authentication → Providers → Google: paste that Client ID + Secret,
       enable the provider.
    3. A Google sign-in with the same email as a code sign-in resolves to the same `auth.users`
       row (Supabase links identities that share a verified email), so either method lands on
       the same customer record.
    4. A first-time Google sign-in links like a code sign-in: `link_my_profile()` matches the
       Google account's (confirmed) email to the record staff saved, or the customer sees
       `/no-account`.
  - **Apple Sign-In was deliberately not built.** It'd otherwise follow the same app-side pattern
    (`provider: 'apple'`) plus its own Apple Developer Program setup (a **Services ID** --
    reverse-domain, not the same as Google's Client ID -- plus a `.p8` signing key rotated every 6
    months). The only reason to add it would be Apple App Store Review Guideline 4.8 (offering one
    third-party login obligates offering Apple's too) -- but this project distributes to iOS as an
    installable PWA (Add to Home Screen in Safari) instead of through the App Store, specifically
    to avoid the $99/year Apple Developer Program membership. No App Store submission means
    Guideline 4.8 doesn't apply. Revisit only if App Store distribution becomes a goal again.
  - Facebook/etc. would follow the same app-side pattern (`provider: 'facebook'`) plus that
    provider's own console + Dashboard config.
- **Biometric login (Face ID / Touch ID / Android biometric) is implemented, native only.** A
  device-level convenience layer on top of the existing Supabase session -- not a separate auth
  method, and it never replaces email/password or OAuth. The underlying account is unchanged;
  biometrics just gate whether the already-signed-in session is shown after the app launches or
  returns to the foreground.
  - Uses [`@aparajita/capacitor-biometric-auth`](https://github.com/aparajita/capacitor-biometric-auth)
    (Capacitor 7-compatible), **not** `capacitor-native-biometric` as originally sketched here --
    that package still pins `@capacitor/core@^3.4.3` (unmaintained for over a year), which would
    have installed a second, incompatible copy of Capacitor's core alongside this project's v7.
  - `UserProvider` (`src/UserProvider.jsx`) owns all of it: `biometricAvailable`/`biometryType` (from
    `BiometricAuth.checkBiometry()`, native platforms only -- always false/none on web, so this
    never shows up in the PWA), `biometricLockEnabled` (this user's own opt-in, persisted in
    `localStorage` keyed by `auth_user_id` since more than one account could sign into the same
    device), and `isBiometricLocked` (the moment-to-moment "show the lock screen" flag, set
    whenever a signed-in user with the preference on cold-starts the app or backgrounds/
    foregrounds it via `@capacitor/app`'s `appStateChange`).
  - `enableBiometricLock()` requires one successful `authenticate()` before persisting the
    preference, so nobody can lock themselves out by enabling it somewhere biometrics don't
    actually work for them. `unlockWithBiometrics()` (used by `BiometricLockScreen`, which
    auto-prompts on mount) and `disableBiometricLock()` round out the pair.
  - Native permissions: `USE_BIOMETRIC`/`USE_FINGERPRINT` in
    `android/app/src/main/AndroidManifest.xml`.
  - `npx cap sync android` has been run and Android is fully wired (Gradle plugin registration
    confirmed). There is no native iOS project (iOS ships as a PWA); if one is ever added with
    `npx cap add ios`, it will also need `NSFaceIDUsageDescription` in `ios/App/App/Info.plist`
    and a `pod install` on a Mac.
