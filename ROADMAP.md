# Roadmap

What's next for the Variety H2O app, the decisions already made (so they aren't re-argued), and
what has shipped. Item letters and numbers are stable: code comments cite them ("ROADMAP item E").

## Next, in order

### Q. Quarterly recap card
A Spotify Wrapped-style card a customer can post: their last quarter in water, branded for the shop, so
sharing it is free word-of-mouth: everyone gets one, on every platform, so every share can bring
someone to the store. Merged in PR #87 (copy and docs in #88) and deployed to the website in
December 2026, where it stays hidden until January; `my_season_stats()` was applied to the live
database on 2026-12-03. The Android app gets it in build 7 (1.2); its native share was verified on the
emulator (2026-12-03): the shared PNG matches the card, a receiving app opens it through the
FileProvider, and cancelling the share sheet shows no error.
- **Quarterly** (owners' call, 2026-12-03; first tried as December-only, like Spotify Wrapped):
  the banner, the `/history` link, and `/recap` itself exist only in the first month of each
  quarter (January, April, July, October; store time) and cover the quarter just ended. January
  2027 brings the first one, for October-December 2026.
- **The deal is in store, not in the app:** the owners pair it with a promotion (post your card
  to your story for at least 12 hours, get 5-10 free gallons), advertised at the counter. Any free
  gallons are credited at the counter like any other; the app tracks no redemptions.
- **Framing:** "Your Oct–Dec 2026 at Variety H2O": months, not seasons or "Q4".
- **On the card:** gallons filled, visits, plastic bottles skipped (16.9 oz, about 7.5 a gallon),
  favorite refill day, customer since, the logo, and varietyh2o.com. Never a name, email,
  customer number, or balance. Water only: ice cream sales are in Square, not the ledger.
- **Where:** a banner on Home and a link on `/history`, both only with 3 or more visits in the
  quarter; the card itself at `/recap`, previewed before any sharing.
- **How:** drawn on a 1080x1920 `<canvas>` (Instagram Story size) from the theme's tokens, no
  drawing library; shared through the Web Share API where the browser can share images (phones,
  the iOS home-screen app), a PNG download elsewhere. The Android app's webview has neither, so
  it writes the PNG to its cache folder with `@capacitor/filesystem` and opens Android's share
  sheet with `@capacitor/share` (through the existing FileProvider; no storage permission). The numbers come from `my_season_stats()`, which counts a visit the same
  way as the assistant and is tested in `season_recap.test.sql`.
- **Left out of v1, on purpose:** comparisons ("top 10% of customers": needs a cross-customer
  function, which RLS rightly blocks) and in-app offers or redemption tracking (the deal runs in
  store).
- **Before January:** the website shows it on its own on 2027-01-01. Android users see it only
  once 1.2 is on Google Play (below).

### Android 1.2 on Google Play
Play still serves 1.1 (updated 2026-11-28). The repo is at versionCode 7, versionName 1.2. The app
bundles its web code, so Android customers get nothing since 1.1 until a new build ships: the
quarterly recap (item Q), linked accounts (item X), and name fixes (item Y).
- **Build from current `main`** (`npm run build:android`), so the bundle carries items X and Y;
  bump versionCode if build 7 was already uploaded to any Play track.
- **Update the Play listing text:** it still mentions passwords and claim codes; customers sign in
  with an emailed code (item G).
- Ship before 2027-01-01, so the first recap reaches Android customers too.

## Later
- **Rewards program and in-app reminders**, shelved until the owners want one (intake
  questionnaire in `src/assets/`). In-app only: no SMS (A2P registration, per-message cost), no
  push. The tier badge stays hidden until then.
- **Owner/staff roles:** split owner powers (data deletion, prices, the assistant) from counter
  staff. One admin role covers it for now.
- **Square catalog sync** for menu prices.
- **Native crash reporting** in the Android app (`@sentry/capacitor`); JavaScript errors are
  already reported.

## Decided against
- **QR membership card and scanning** (item H, 2026-11-26): customers give their number or name at
  the counter and staff find them in 3 characters, so a card and a scanner (or camera code) would
  add work without saving any.
- **Apple Sign-In and a native iOS project:** iOS ships as an installable web app, not through the
  App Store, so neither is needed. Recreate with `npx cap add ios` if that changes.
- **Phone-number login / SMS:** tried and reverted (`ac7e935`); email codes instead.
- **Admin MFA** (PR #37): removed by the owners' choice.
- **Facebook login:** email codes and Google cover sign-in; Facebook needs a Meta developer app and
  possibly business verification.
- **Google sign-in inside the Android app:** Google blocks it in embedded webviews; it's web-only.
- **TanStack Query** (item B): one search list and one details panel didn't justify it.
- **CSS Modules, Tailwind, or a component library** (item I): shared style objects in
  `src/styles.js` are enough at this size; revisit if the screens multiply.

## Done

**At a glance (2026-09-11 to 2026-11-30):**
- **Result:** a family business's paper index-card prepaid-water ledger replaced by a secured,
  tested web app at varietyh2o.com and an Android app on Google Play.
- **Scale:** about 225 commits and 82 pull requests; about 400 real customer records migrated;
  244 app tests and 8 database test suites, run in CI on every PR; dependency updates from
  Dependabot.
- **Stack:** React + Vite + Capacitor (Android), Supabase (Postgres, Auth, Row Level Security,
  Realtime, Edge Functions), Netlify, Resend, Sentry, GitHub Actions, the Claude API.
- **How it was built:** with Claude Code working against live services through MCP servers
  (Supabase, Netlify, Sentry, WordPress.com) and browser automation. The owner kept every decision
  involving real money, customer data, or production; since PR #81, Claude's access to the live
  database is read-only, so the owner applies every migration.

The app started as a React + Vite + Capacitor scaffold (2026-04-08) with placeholder data and an
unsecured database.

### Y. Name fixes, approved by staff (2026-12-18)
Imported names have typos. The owners' call (2026-12-18): a customer asks for the right spelling
in Settings, and it changes nothing until staff approve it, so a joke or profane name never
reaches the counter screen and no word filter is needed.
- **Customer:** Settings has "Your name": the name on file, a box to send the right one
  (`request_my_name_change()`), and, while one is waiting, what they asked for and Cancel.
- **Staff:** the counter screen lists waiting requests ("old → new", Approve / Reject,
  `admin_name_requests()`, `admin_review_name_request()`); approving renames the account and any
  accounts linked to it (item X). A customer's details also show the request, plus a Name field
  staff can edit directly (`admin_set_customer_name()`), which clears any request.
- **Rules:** names are trimmed, single-spaced, 2 to 80 characters. Customers still can't write
  any profile column; everything goes through these functions. Tested in
  `name_requests.test.sql`.
- **Shipped** (PR #105, 2026-12-18): the schema went into the live database before the app
  deployed, since the app reads the new request column at sign-in.

### X. Linked accounts: one customer, several numbers (2026-12-18)
Some customers have one account per water type: one number for Purified, another for
Remineralized, sometimes a third for Alkaline (17 or more in the imported list, by matching
names). The owners' call
(2026-12-18): keep each number, balance, and ledger as it is, and link them under one login rather
than merge them.
- **Data:** `profiles.primary_profile_id` points a linked account at the main account, which holds
  the email and the login. One level only (no chains), and a linked account has no email or login
  of its own (a check constraint and `profiles_check_link()`). RLS reads through
  `my_profile_ids()`, so the main account's login sees each linked account and its ledger, and no
  one else's. Tested in `linked_accounts.test.sql`.
- **Staff:** a customer's details have "Linked accounts": type another customer number to link it
  (`admin_link_customer`), or unlink one (`admin_unlink_customer`). Each number still has its own
  counter card, so a fill goes on the right water type. Search shows "Linked to #N", and a linked
  account isn't counted as "No login yet".
- **Customer:** Home shows a balance card per account ("Purified Water · #2103"), and the recent
  list says which account each entry is on. `/history` shows all accounts together or one at a time
  (`?account=2103`, what each card's Activity opens). The quarterly recap covers all of them.
- **Deleting data:** the main account's data can't be deleted while accounts are linked to it;
  delete (or unlink) those first. Deleting a linked account's data unlinks it.
- **Shipped** (PR #103, 2026-12-18): the schema is in the live database, and staff linked 23
  accounts to 21 main accounts. Three possible pairs are left for the owners to decide.
- **Left:** a main account with no email can't sign in yet, so staff ask those customers for one
  at the counter (a linked account can never hold an email or login of its own).

### 3. "Ask the ledger" assistant: eval suite (2026-12-18)
The assistant is live (2026-10-16): owners ask plain-language questions about customers,
balances, and visits, and get answers from the live data. The eval suite is built
(`supabase/evals/`): 27 owner questions, 8 of them safety cases (write requests, raw SQL, emails,
made-up data, off-topic, and prompt injection planted in a customer name and a ledger note), asked
of the real model against a synthetic store and graded against known facts. Building it turned up
a ledger bug, now fixed: undoing a customer's latest entry left it as their last visit, so they
stayed "active" for 60 days.
- **Free, in CI:** the expected facts match the seeded data, and the grader works.
- **Paid, by hand:** the model run (`npm run eval:assistant`, or the "Assistant evals" workflow
  signing in keylessly through workload identity federation; see `docs/DEVELOPMENT.md`).
- **First paid run** (2026-12-18, Sonnet 5.5): 25 of 27, about 106k input and 5k output tokens.
  Both misses were right answers: a `\b` saved as a raw backspace in the undone-purchase check, and
  the planted-instruction case answering "Four" and quoting the planted text. Fixed the check; the
  prompt now asks for digits and says not to repeat instructions found in names or notes.
- **After the prompt change** (2026-12-18, PR #102): 27 of 27 with Sonnet 5.5, about 113k input
  and 5k output tokens.
- **Deployed** (2026-12-18): the tuned prompt is live in the `admin-assistant` Edge Function and
  was checked working.

**Rules it's built on, and keeps:**
- Runs in a Supabase Edge Function; the Anthropic API key lives only in its secrets.
- Claude calls a fixed set of read-only, parameterized Postgres functions (`assistant_*`, `STABLE`,
  `SECURITY INVOKER`, admin-only, tested in `assistant_tools.test.sql`). No raw SQL, no write path,
  no service-role key: the function uses the admin's own login.
- Admin only, checked server-side. Every answer shows which lookups ran, with what parameters.
- Logs carry tool names, tokens, and timing, never the question, arguments, or results.
- Definitions: a **visit** is one customer on one store-local day (Tucson) with a fill or purchase;
  **inactive** means no visit in 60 days, including never-visited (the admin screen uses the same
  rule). Lookups match number, name, or email; emails are never sent to the model.
- Test accounts (`profiles.test_account`, the Play reviewer's login) are left out of every answer,
  so made-up balances never read as real business (PR #86; database-only, applied to the live
  database 2026-12-03).
- Out of scope: customer-facing chat, write actions, auto-sent messages. A possible follow-on:
  draft win-back messages for owners to review and send themselves.

### iOS "Add to Home Screen" before sign-in (2026-12-14)
The welcome email sends customers to varietyh2o.com/login, mostly on iPhones. An installed web app
on iOS keeps its own storage, apart from Safari's, so signing in first in Safari meant signing in
again (a second code) inside the installed app. Now an iPhone or iPad browser that hasn't
installed the app sees "Add Variety H2O to your Home Screen" in place of the code form, with the
Share > Add to Home Screen steps one tap away.
- **Skippable** (owners' call): "Continue in the browser" shows the normal sign-in, for anyone who
  can't (another app's built-in browser has no Add to Home Screen) or won't install. Nothing is
  stored, so it's offered again on the next visit; Staff sign-in stays one tap away.
- **Detected by feature, not user agent:** `navigator.standalone` exists only in iOS and iPadOS
  browsers (true once installed), plus a touch screen to rule out a Mac. Android browsers, desktop
  and the Android app never see it (`src/lib/install.js`, tested in `install.test.js`).
- iOS has no install prompt a page can trigger, so the app can only explain the steps.

### W. Welcome email for new and imported customers (2026-12-14)
Until now, adding a customer sent nothing: they learned about their account only if staff told
them. With the real-customer pilot starting (week of 2026-12-14), adding a customer now emails
them their customer number and how to sign in (varietyh2o.com/login, that email, the 6-digit
code). Staff see on the new customer's card whether it went out; if it didn't, the customer is
still added and staff explain sign-in in person.
- **How:** the `welcome-email` Edge Function, called by the app after `admin_add_customer`
  succeeds. It runs as the signed-in admin (no service-role key), reads the address from
  `admin_get_customer()` rather than the request, and sends only to customers with no login yet,
  through Resend's HTTP API with a per-customer idempotency key. Setup: `SUPABASE_SETUP.md`
  section 8a. The privacy policy says customers get this email.
- **Done 2026-12-14:** Resend key (`RESEND_API_KEY`, sending only), the Edge Function secret, and
  the function deployed; the `link_my_profile()` fix below applied in the SQL editor; the Confirm
  signup template switched to the code. On the PR #93 preview, a new test customer got the welcome
  email, signed in with a 6-digit code, and linked.
- **Deployed** to production 2026-12-14: PR #93 (`6970f13`), then PR #95 (`d37f262`). The
  `link_my_profile()` fix and its docs came after #93 merged (PR #94; database-only, applied
  earlier the same day). Both paths were checked on production the same day: a new customer and an
  imported one each got the email, and the staff screen said so.
- **Found while testing it (2026-12-14): no first-time customer could sign in with a code.**
  `link_my_profile()` refused any login with a password, to stop one planted before a customer's
  first sign-in, but Supabase gives every emailed-code sign-up a random password, so every new
  customer landed on `/no-account` (Google sign-ins worked). The database test had modeled code
  logins as password-less, so CI never saw it. The owners dropped the rule and accepted the narrow
  risk (someone who knows a customer's email signs up first and can then see that one customer's
  balance and history); a confirmed email is still required, so "Confirm email" must stay on.
  Also found: the Auth **Confirm signup** template still sent a link, not the code.
- **Imported customers too** (PR #95): saving an imported customer's email at the counter
  (`admin_set_customer_email`) sends the same email, and the "Saved" line says whether it went
  out. The duplicate-send key now covers the customer and the (hashed) address, so a corrected
  typo still reaches the right inbox. The footer reads "added this address to your customer
  account", which fits both. None of the 400 imported customers had an email yet (2026-12-14),
  so there was nothing to send in bulk.

### Android 1.1 (2026-11-27 to 11-28)
The Play app had bundled the 1.0 web app since October, and 1.0 no longer worked against the
database: retiring claim codes (PR #41) dropped a column it asked for, so a password sign-in went
through but loaded no data. 1.1 ships everything since: emailed-code sign-in, the visual
refresh, error reporting, history by day, and the admin screens. Sent to Play review on
2026-11-28 as versionCode 5, replaced by 6 the same day (see the service worker below).
- **N. Release checks** (PR #63): backups and phone-to-phone transfers are off
  (`allowBackup="false"` plus data extraction rules for Android 12+), so a sign-in session never
  leaves the phone. `npm run build:android` tags error reports with the local git commit (steps in
  `docs/DEVELOPMENT.md`). Play's Data safety form now lists crash logs and diagnostics (collected
  for analytics, not shared) and the emailed-code sign-in; the reviewer account has a new password.
- **Upgrade test on an emulator** (Google Play image, through internal testing): 1.0 from Play
  updated to 1.1, which opened as 1.1 and still signed in.
- **No service worker in the Android app** (PR #69): the web view can't fetch `sw.js` ("An unknown
  error occurred when fetching the script"), so build 5 sent that error to Sentry on every launch.
  1.0's registration had failed the same way, so there was never an old cached copy to clear. The
  Android build now registers none (versionCode 6); the website keeps its offline cache.
- **Fingerprint unlock fixed** (PR #64): Android's prompt is its own see-through screen, and
  closing it counted as the app coming back, so every unlock locked again at once. The app now
  re-locks only after it has really been in the background. The lock screen's "Log out instead"
  button was unreadable on the light theme; it now uses the secondary button style.

### Architecture and design audit (2026-11-24 to 11-26)
A review asked how the app would be built from scratch, knowing what we know now. The money parts
stayed (one ledger function, column grants and RLS, `schema.sql` with SQL tests, a read-only
assistant); most of what changed above them dated from the starter template.
- **A. Starter leftovers removed** (PRs #39, #40): starter CSS, an unused notifications plugin, a
  login-linking step that could never work.
- **G. One way to sign up** (PR #41): customers sign in with an emailed 6-digit code (Google too, on
  the web). Staff add a customer with a required email; the first sign-in with that confirmed email
  links the login through a `SECURITY DEFINER` function, so the browser never chooses a record.
  Unknown emails are told to ask staff. Claim codes retired. Staff sign in with a password, so
  admin access never waits on an email. Codes are sent through Resend from `no-reply@varietyh2o.com`.
- **L. Content fixes** (PR #41): facts-only water descriptions the owners approved; the
  balance-based tier badge hidden.
- **B. Server-side admin search** (PR #41): `admin_search_customers` and friends, so no browser
  holds every customer; sign-in loads only the user's own record and 5 latest entries.
- **C. Data model** (PR #44): ledger entries have a `kind` (purchase, fill, correction, forfeit);
  mistakes are fixed with a linked correction, never an edit; `member_since` is a date.
- **D. Real URLs** (PRs #46, #47): every section has its own address, so back, reload, and links
  work; the admin's search text stays out of the URL. A failed history read no longer blocks
  sign-in.
- **E. Menu, prices, and hours in the database** (PR #48): the admin edits them at `/admin/menu`;
  every edit is logged in `menu_changes`; categories stay in code. Offline, the last loaded menu
  shows with its date.
- **I. Visual refresh** (PR #49): light by default, dark when the device is; one brand header;
  left-aligned, calmer type; every color a `--vh2o-*` token.
- **J. Error reporting** (PRs #50, #52, #53): Sentry, errors only, with nothing that identifies a
  customer (no user, IP, cookies, or console output; emails and URL queries scrubbed). A crash shows
  a reload screen. Production builds upload source maps without serving them, and each release is
  tied to its commit. Ready for Sentry 11 (PR #80), which replaced `sendDefaultPii` with
  `dataCollection` and collects user info, cookies, headers, and bodies when it's unset: every
  category is set off, and its Console integration is left out. Checked against the real SDK:
  reports carry `infer_ip: "never"` (the old config sent `"auto"`, so Sentry would store IPs).
- **H. History customers can read** (PR #56): Home's recent activity and a full `/history` page
  (loaded 50 at a time) are grouped by store-local day, and every entry shows its staff note, not
  only corrections; the note box says the customer sees it. (Before this shipped, the live ledger
  held two notes, both harmless.) The QR card was dropped (see Decided against).
- **F. Counter-first admin screen** (PR #56): the search box comes first; a customer's card leads
  with the balance, an amount with jug buttons (+1, +3, +5 add up) and package buttons (50, 100),
  and large Filled/Bought buttons that save at once. Instead of a confirmation sheet, Undo is
  offered for 10 seconds; it records a correction ("Undone at the counter") that the customer
  sees. A fill larger than the balance is blocked before it's sent. Water type, email, history,
  and data deletion fold under "Customer details". "Ask the ledger" moved to its own tab,
  `/admin/assistant`. No database change.
- **Smaller first load** (PR #57, from the Lighthouse "unused JavaScript" finding): every screen
  except the menu and Home loads when first opened (admin screens prefetch once the admin signs
  in), and Sentry loads after the page does, queueing earlier errors. First download 680 kB to
  523 kB (198 to 153 kB gzipped). A deploy that replaces a file an open page still needs triggers
  one reload instead of a crash. Most of what's left is React (about 210 kB) and the Supabase
  client (about 210 kB, including storage and realtime code it can't drop).
- **O. Security housekeeping** (PR #61): production dependencies have no known vulnerabilities
  (`@capacitor/cli`, a build tool, moved to dev dependencies; non-breaking fixes applied). The
  dev-only findings left are in build tooling that never ships: the PWA plugin's `glob`/`minimatch`
  (fixed only by downgrading the plugin) and the Capacitor CLI's iOS helper (no iOS project).
  `menu_changes.changed_by` is indexed; the advisor's "unused" actor index stays, documented. The
  advisor's remaining warnings are the accepted ones.
- **Dependency updates and a security policy** (PR #71): Dependabot opens grouped update PRs
  monthly (npm minor and patch in one, GitHub Actions in one, majors one each; Capacitor majors
  stay manual, since they need a native migration). Netlify builds no Deploy Preview for them;
  CI still lints, tests, and builds each one. `SECURITY.md` says how to report a vulnerability
  and asks testers to use their own copy of the database, and a PR template carries the
  checklist from `AGENTS.md`.
- **Security review: what the public key can reach** (PR #82): 36 attacks as a logged-out
  visitor and a signed-in customer, against a local copy built from `schema.sql`, all blocked
  (no data changed). Hardening: signed-in users can only read `profiles` (plus the water-type
  column) and the ledger, so deletes, truncates, and ledger writes are refused outright instead
  of relying on RLS having no policy for them; emails are unique ignoring case, so sign-in's
  case-insensitive match can't find two records. `api_access.test.sql` keeps the attacks in CI,
  and the test stub now grants ALL like real Supabase. Claude's Supabase MCP is read-only
  (PR #81).
- **P. Accessibility behind sign-in** (PR #61): axe-core checks the counter, a customer's details,
  the history sheet, the assistant, the menu editor, Home, `/history`, and the sign-in screens in
  CI (`Accessibility.test.jsx`), and a real-browser pass covered the same 9 screens at phone and
  desktop width, light and dark, color contrast included. Fixed: every screen now has a `<main>`
  landmark, each admin page has an h1, `/history`'s day headings no longer skip a level, and the
  phone header's account button is announced with the initials it shows.
- **M. Backups and a tested restore** (PRs #59, #60): the free plan has no backups, so a nightly
  GitHub Action dumps the app's tables as `backup_reader`, a login that can read but never write
  (tested in `backup_role.test.sql`), encrypts the dump with the owners' age key, and keeps it 90
  days as a private artifact. Restores need only a browser: three pastes into a new project's SQL
  editor. Rehearsed 2026-11-27 into a scratch project; every customer, balance, ledger entry, and
  price matched live. Logins aren't backed up (Supabase keeps them out of reach); customers
  re-link by email on their next sign-in. Steps and the rehearsal log: `docs/BACKUP_RESTORE.md`.
- **Lighthouse fixes** (PR #58): the Nunito font is served from the site instead of Google Fonts
  (no render-blocking third-party stylesheet, and no visitor IP sent to Google, so the privacy
  policy's Google row now covers only Google sign-in); the service worker registers with a
  deferred script (which quietly turned off `autoUpdate`'s take-over, so each deploy waited until
  every window of the site closed; fixed 2026-12-03, and CI now checks the built `sw.js`); the browser opens the Supabase connection while the app loads; the logo comes
  as 240px/480px WebP (13 kB or 27 kB instead of 38 kB); hashed assets are cached for a year; the
  app icon is declared maskable for Android. README screenshots retaken with made-up customers.
  Left as is: the "touch targets" flag (menu rows scrolling under the sticky tab bar) and the
  preview-only findings (noindex, Netlify's toolbar script, source maps not served).
- **K. Showcase README** (PR #43): product-first README; developer detail in `docs/DEVELOPMENT.md`.

### Earlier phases
- **Secure backend and launch** (2026-09-11 to 09-14): closed an RLS hole that let customers edit
  their own balance; every balance change now goes through one atomic, admin-only function that
  writes a matching ledger entry. Migrated about 400 customers (balances credited in person as each
  paper card is retired). Real menu from the Square catalog. Moved varietyh2o.com from WordPress.com
  to Netlify, keeping the domain's email.
- **Delivery workflow and native groundwork** (09-17 to 09-18): manual production deploys with
  preview builds per PR, branch protection, Realtime balance updates, security advisories fixed,
  the test suite and CI, biometric unlock, the permanent Android app ID, and a Google Play
  organization account.
- **Android release build** (09-26 to 09-27): release signing, a privacy policy page, and a
  toolchain upgrade to Capacitor 8.
- **Google sign-in and a UX overhaul** (09-27 to 09-29): Google sign-in fixed end to end; an
  accessibility and readability pass (keyboard access, labels, contrast, 44px targets, focus-trapped
  dialogs); design tokens; layouts for tablet and desktop (PRs #18-#20).
- **Play submission and hardening** (10-01 to 10-15): brand icons, an account-deletion page and an
  admin "Delete personal data" action that keeps the ledger, `is_admin()` answering only for the
  caller, dependency upgrades, and `App.jsx` split into modules. Android 1.0 went live on Google
  Play (US).
- **Assistant and audit fixes** (10-16 to 11-24): the "Ask the ledger" assistant, Lighthouse fixes,
  admin writes limited to the ledger (`profile_writes.test.sql`), and the app moved to the repo
  root.

## Layout for tablet and desktop
Built in PRs #18-#20; applies to any new or reworked screen.
- Decided by the window's size (`useSizeClass()` in `src/lib/ui.js`, mirrored on
  `<html data-size>`), never by user agent.
- **Phone:** < 600px wide, or any window < ~500px tall. Edge-to-edge, tab bar (see below).
- **Tablet:** 600-1023px. Tab bar (see below), 2-column grids where useful.
- **Tab bar edge:** at the top, under the logo, on the web (site and installed PWA), because
  Netlify's free plan pins a "Powered by Netlify" badge, which can't be hidden, to the bottom-right
  corner; the web also leaves 96px under the content for it. The Android app (no badge) keeps the
  bottom tab bar, so this needed no Play release. In a window under 500px tall (a phone held
  sideways), the logo scrolls away and only the tabs stay stuck (PR #79), so the header keeps
  63px of the screen instead of 123px.
- **Desktop:** >= 1024px. Top bar with the logo and tabs; content up to ~1200px (admin ~1400px).
- **Admin:** customer list and the selected customer side by side on desktop and tablet landscape,
  stacked otherwise; search over name, email, and customer number.
- Who uses what: staff run the admin side on a laptop; customers are almost always on phones.
- Same data and features at every size; only the arrangement changes. Everything is left-aligned.
- The Android app locks portrait on phones only; the installed web app doesn't lock.
