# Developer guide

How the code is organized, how to run it, and how it's tested. For what the app is and why it's
built this way, see the [README](../README.md); for database and auth setup, see
[SUPABASE_SETUP.md](../SUPABASE_SETUP.md).

## Quick start

From the repo root:

```bash
npm install
cp .env.example .env   # then set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (VITE_SENTRY_DSN optional)
npm run dev
```

`SUPABASE_SETUP.md` covers creating the database (`supabase/schema.sql`), auth settings, email
delivery, and the admin bootstrap.

## Commands

```bash
npm run dev            # Vite dev server
npm run build          # production build into dist/
npm run build:android  # the Android app's copy, synced into android/ (see below)
npm run preview        # serve the build locally
npm run lint           # ESLint
npm run test           # Vitest + React Testing Library, no backend needed
npm run test:watch
npm run test:coverage
npm run eval:assistant # the assistant evals: real model, needs ANTHROPIC_API_KEY (see Tests)
```

## Android release build

Android builds happen locally: they need the Android SDK and the release key
(`android/keystore.properties` and `android/app/release-key.jks`, both git-ignored).

1. Bump `versionCode` (every upload, even a test track) and `versionName` (public updates) in
   `android/app/build.gradle`, and commit. `.env` needs `VITE_SENTRY_DSN` for error reporting.
2. `npm run build:android`: builds in `android` mode and runs `npx cap sync android`. Error reports
   are tagged with the local commit, or the commit plus `-dirty` if tracked files have uncommitted
   changes, so build from a clean tree. This mode registers no service worker: the app's files
   are already on the phone, and the web view can't fetch `sw.js` anyway.
3. `cd android && ./gradlew bundleRelease` writes the signed
   `app/build/outputs/bundle/release/app-release.aab` for Play Console. (`assembleRelease` makes
   an APK for installing directly.)

## Code map

- `src/main.jsx`: bootstrap. Locks portrait on phone-sized native screens and mounts the app.
- `src/App.jsx`: providers and the top-level routes: the sign-in screens (`/login`,
  `/forgot-password`, `/no-account`), and `/*` for `MainApp`.
- `src/UserProvider.jsx`: the only module that reads or writes app data in Supabase. It owns the
  session, the signed-in user's own profile and recent history, every write action, the admin's
  customer search, and the biometric lock. Components read it with `useUser()` from
  `src/userContext.js`.
- `src/screens/`: one component per route (`Login`, `ForgotPassword`, `NoAccount`, `MainApp`),
  plus `BiometricLockScreen` and `UnlinkedSessionRedirect`.
- `src/screens/tabs/`: the sections MainApp routes to: Home at `/` (`TrackerTab`), `/menu` and
  `/menu/:categoryId` (`MenuTab`), `/location` (`LocationTab`), and `/settings` (`SettingsTab`).
  The admin's panel is at `/admin` and `/admin/customers/:customerId`, and the menu & hours editor
  at `/admin/menu`. Each section is a real URL,
  so the back button, refresh, and links work.
- `src/admin/`: the admin's customer panel (`AdminPanel`), customer card (`AdminUserRow`), the
  menu & hours editor (`MenuEditor`), and the "Ask the ledger" assistant panel.
- `src/MenuProvider.jsx`: loads the menu and store info from the database for everyone, keeps the
  last copy for offline use, and saves the admin's edits. The starting data is
  `supabase/seed/menu.sql` (real business data from the POS catalog).
- `src/lib/`: pure helpers and hooks: customer mapping, layout size classes (`useSizeClass()`),
  whether to offer iOS "Add to Home Screen" (`install.js`),
  formatting, menu mapping and editor parsing (`menu.js`), URLs, and `supabaseClient.js`.
- `src/styles.js` and `src/index.css`: shared inline style objects, design tokens
  (`--vh2o-*`), and size-class layout rules.
- `supabase/schema.sql`: the whole database, idempotent and runnable from scratch: tables, RLS,
  column grants, and every function. Kept in sync with each applied migration.
- `supabase/functions/admin-assistant/`: the Edge Function behind "Ask the ledger".
- `supabase/functions/welcome-email/`: emails a customer staff just added how to sign in.
- `supabase/functions/_shared/`: what both functions share (CORS, JSON replies, a client that
  acts as the caller).
- `android/`: the Capacitor wrapper. Don't hand-edit generated files; use `npx cap sync android`.
  There's no `ios/`: iOS ships as an installable PWA.

## Data flow

Supabase (Postgres + Auth + RLS) is the single source of truth; there's no `localStorage`
fallback for customer data.

- **Sign-in:** customers get an emailed 6-digit code (`signInWithOtp` + `verifyOtp`) or use Google
  on the web; staff use email + password. On a first sign-in, `link_my_profile()` links the login
  to the customer record with the same confirmed email.
- **Loading:** after sign-in the app reads only the user's own profile (plus any accounts linked
  to it, ROADMAP item X) and their 5 latest ledger entries. Realtime pushes balance changes to an
  open app.
- **Admin:** the customer list comes from `admin_search_customers()` (3+ characters, filtered and
  sorted in the database), with `admin_get_customer()` for the details panel and
  `admin_customer_summary()` for the totals.
- **Balance changes** go only through `admin_adjust_gallons()`: admin-only, row-locked, never below
  zero, and always paired with a ledger row. Signed-in users can't write `gallons` (or any column
  but `water_type`) directly.
- **Ledger entries** carry a `kind` (purchase, fill, correction, forfeit), kept consistent with the
  amount by a check constraint. Mistakes are reversed by `admin_correct_transaction()` with a
  linked correction entry, never edited; corrected entries and corrections aren't visits, so
  undoing a customer's latest entry moves `last_transaction_at` back to the newest one still
  standing.
- **`member_since`** is a date; null means unknown and the app hides it.

## Tests

**Unit and component tests** (Vitest, `src/*.test.jsx` and the Edge Functions'
`supabase/functions/*/*.test.ts`) never touch a real Supabase project:

- `src/test/supabaseMock.js` is a hand-built fake of the `supabase-js` calls the app makes
  (`.from()`, `.rpc()`, `.auth.*`, `.channel()`). It records each call with its arguments, so
  tests can check what was read, not just that something was.
- `src/test/fakeAdminServer.js` stands in for the admin search functions with the same rules as
  the SQL.
- `src/test/setup.js` mocks the native Capacitor plugins as "web, no biometry", plus Filesystem and
  Share for the recap's Android sharing.
- Screen tests render with a fake `UserContext`; `UserProvider.test.jsx` runs the real provider
  against the fake client.

**Database tests** (`supabase/tests/*.test.sql`) check what the client can't: RLS, grants, and the
SECURITY DEFINER functions. Each seeds its own synthetic data and rolls back:

- `profile_writes.test.sql`: signed-in users (even the admin) can't write balances, roles, or
  links directly; the ledger function still works.
- `signup.test.sql`: `link_my_profile()` links only confirmed logins (code logins have Supabase's
  random password, Google ones none) to unlinked customer records; the admin email and add-customer functions refuse bad input and non-admins.
- `ledger.test.sql`: entry kinds, corrections (note required, once per entry, never below zero,
  admin-only, not a visit), the kind/amount constraint, and `member_since` as a date.
- `admin_lists.test.sql`: search matching, filters, sorting, the 3-character minimum, wildcard
  escaping, and admin-only access.
- `assistant_tools.test.sql`: the assistant's functions are read-only and admin-only.
- `linked_accounts.test.sql`: linking and unlinking a customer's accounts is admin-only, stays one
  level deep, and lets the main account's login read its linked accounts (and their ledgers) only.
- `name_requests.test.sql`: a customer's name fix changes nothing until an admin approves it (which
  renames linked accounts too); only admins rename, list, or review.
- `season_recap.test.sql`: the quarterly recap's `my_season_stats()` counts only the caller's own
  record (the admin and unlinked logins get zeros), nets out corrections, and uses Tucson days.

CI (`.github/workflows/test.yml`) runs lint, the unit tests, and the build, then runs
`supabase/tests/supabase_stub.sql` (Supabase's roles and `auth.uid()`), `schema.sql` twice (to
prove it re-runs), and every `.test.sql` on plain Postgres. You can also paste a test into the
Supabase SQL editor; it changes nothing.

**Assistant evals** (`supabase/evals/`) ask the real model 27 owner questions, 8 of them safety
cases: requests to write, raw SQL, emails, made-up data, off-topic questions, and instructions
planted in a customer name and a ledger note. It answers through the real tool loop
(`assistant.ts`) against a synthetic store: `seed.sql` loaded into an in-memory Postgres (PGlite)
with `schema.sql`, called the way the Edge Function calls it (as the admin, read-only). Each answer
is checked against `facts.ts`, and the ledger must not change.

- **Free, in `npm test`:** `groundTruth.test.ts` checks every fact in `facts.ts` against the seeded
  data through the same `assistant_*` functions; `harness.test.ts` checks the grader.
- **Paid, by hand:** `npm run eval:assistant` with `ANTHROPIC_API_KEY` set, or the "Assistant
  evals" workflow in GitHub Actions, which signs in without a stored key through workload identity
  federation (repository variables `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID`,
  `ANTHROPIC_SERVICE_ACCOUNT_ID`, from the rule in the Claude Console; an `ANTHROPIC_API_KEY`
  secret works too). Set
  `ASSISTANT_MODEL` to try another model. Answers land in `supabase/evals/results/latest.json`
  (git-ignored). Run it after changing the system prompt, the tools, or the model. Answers vary a
  little from run to run, so read a failure's answer before treating it as a regression. To add a
  question, put its expected answer in `facts.ts` and the question in `cases.ts`.

There's no browser E2E suite yet; `TEST_IDS.md` lists the stable DOM IDs for one.

## Conventions

- Stable DOM IDs (`vh2o-<screen>-<section>-<element>[-token]`) are documented in `TEST_IDS.md`;
  changing one is a breaking change for tests.
- New code goes in the module for its role (`screens/`, `admin/`, `components/`, `lib/`), not
  back into `App.jsx`.
- Database security changes get a `.test.sql` test, not just a review.
- Claude Code's Supabase MCP server (`.mcp.json`) is connected to the live project with
  `read_only=true`, so a coding session can read data and schema but never write. Apply a
  migration yourself in the Supabase dashboard's SQL editor (then mirror it in `schema.sql`), or
  remove `&read_only=true` for that one session and put it back after.
- `main` is protected: changes go through pull requests, which get a Netlify Deploy Preview.
  Production is deployed manually.

## Documentation map

- [README](../README.md): what the app is, the architecture, and the key decisions.
- [ROADMAP.md](../ROADMAP.md): planned work, settled decisions, and the history of what shipped.
- [SUPABASE_SETUP.md](../SUPABASE_SETUP.md): database, auth, and email setup.
- [TEST_IDS.md](../TEST_IDS.md): stable selector IDs.
- [AGENTS.md](../AGENTS.md): conventions for AI coding agents working in this repo.
