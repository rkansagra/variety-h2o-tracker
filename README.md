# Variety H2O + Ice Cream

A prepaid-water ledger for a family-owned water and ice cream shop in Tucson, Arizona. Customers
buy gallons of purified water in advance and fill their jugs over time; the app replaced the paper
index card that tracked each customer's balance.

**Live:** [varietyh2o.com](https://varietyh2o.com) (since September 2026) · Android on
[Google Play](https://play.google.com/store/apps/details?id=com.varietyh2o.app) (since October
2026) · iOS as an installable web app

<table>
  <tr>
    <td><img src="docs/screenshots/phone-home.png" alt="A customer's balance and recent history on a phone" width="240"></td>
    <td><img src="docs/screenshots/phone-sign-in.png" alt="Signing in with an emailed 6-digit code" width="240"></td>
    <td><img src="docs/screenshots/phone-menu.png" alt="The ice cream menu on a phone" width="240"></td>
  </tr>
  <tr>
    <td align="center">Customer balance and history</td>
    <td align="center">Passwordless sign-in</td>
    <td align="center">Menu</td>
  </tr>
</table>

<img src="docs/screenshots/desktop-admin.png" alt="The admin customer panel on desktop: server-side search with filters, and one customer's card with Bought/Filled buttons">

*The admin view on desktop. Screenshots use made-up customers.*

## What it does

- **Customers**, almost always on their phones, see their gallon balance and every fill and
  purchase, grouped by day with any note from staff, updated live when staff ring them up. They
  sign in with a 6-digit code sent to their email; there are no passwords. Every quarter,
  regulars get a Spotify Wrapped-style card of their last three months, ready to post to their
  story.
- **Staff** run the counter from a laptop: type 3 characters of a customer's number or name, tap jug
  sizes (5 + 5 for two jugs) or a prepaid package, and press Filled or Bought. It saves at once
  and offers Undo for 10 seconds instead of asking "are you sure?" every time. Staff also add
  customers and handle account-deletion requests. On its own tab, an admin-only assistant answers
  plain-language questions about the ledger ("Who hasn't come in for 60 days?").
- **Everyone** can browse the menu and find the store. The menu, prices, and hours live in the
  database and the owners edit them in the app, with every change logged; offline, the app shows
  the last menu it loaded.
- One codebase serves phones, tablets, and desktops, on the web, as an Android app, and as an
  iOS home-screen app.
- Light by default, dark when the device is: one set of color tokens drives both themes.

About 400 customer records were migrated from the shop's existing list. Each customer moves off
paper on their next visit: staff credit the balance from their index card, retire the card, and
the customer signs in with their email, which links their login to their record.

## Architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    web["Web app and iOS PWA<br/>React + Vite"]
    android["Android app<br/>Capacitor"]
  end
  netlify["Netlify<br/>static hosting"]
  subgraph supabase[Supabase]
    auth["Auth<br/>email codes, Google,<br/>staff password"]
    db[("Postgres<br/>RLS + column grants<br/>ledger functions")]
    realtime["Realtime"]
    assistant["Edge Function<br/>admin-assistant"]
    welcome["Edge Function<br/>welcome-email"]
  end
  resend["Resend<br/>email"]
  claude["Claude API"]
  sentry["Sentry<br/>error reports"]

  netlify -->|"serves"| web
  web --> auth
  android --> auth
  web -->|"RPC + REST"| db
  android -->|"RPC + REST"| db
  db --> realtime
  realtime -->|"balance updates"| web
  auth -->|"sign-in codes"| resend
  web -->|"new customer added"| welcome
  welcome -->|"admin_get_customer,<br/>as the caller"| db
  welcome -->|"welcome email"| resend
  web -->|"admin questions"| assistant
  assistant -->|"read-only functions,<br/>as the caller"| db
  assistant --> claude
  web -->|"scrubbed errors"| sentry
  android -->|"scrubbed errors"| sentry
  netlify -->|"source maps,<br/>at build time"| sentry
```

There's no application server. The browser talks to Supabase directly, so the rules that matter
live in the database: row-level security, column-level grants, and a handful of `SECURITY
DEFINER` functions that check who's calling. A signed-in user can read their own rows but write
no table directly, apart from one column; every other change goes through those functions.
`api_access.test.sql` tries what anyone holding the public key could, as a logged-out visitor and
as a customer. The only server-side code is one Edge Function for the assistant. Netlify serves the static build; the Android app wraps the same build with
Capacitor.

## Design decisions

### Balances change only through the ledger
A balance is money the customer has already paid, so no client can set it. Signed-in users,
including the admin, can't update `gallons` at all. Column grants allow writing only
`water_type`. Every change goes through one function, `admin_adjust_gallons()`. It re-checks that
the caller is an admin, locks the customer's row so two registers can't race, refuses to go below
zero, and writes the balance and its ledger row in the same transaction. The ledger and the
balance can't drift apart. A mistake is never edited away: staff record a correction that
reverses it, linked to the original and with a note saying why. The counter's Undo works the same
way, so it's a correction the customer can see in their history, not a deleted row. `profile_writes.test.sql` and
`ledger.test.sql` try each forbidden write and expect the database to refuse it.

### Passwordless sign-up that links accounts safely
Staff create the customer record with the customer's email. When the customer later signs in
with a code sent to that address, `link_my_profile()` links the login to the record. It does
that only when the email is confirmed, which proves the person reading that inbox signed in.
An earlier version also refused any login with a password, to stop one planted before the real
customer's first sign-in; it turned out Supabase gives every code sign-up a random password, so
that refused every new customer, and the owners accepted the narrow risk instead. The browser
never chooses which record to link. `signup.test.sql` covers each case, with logins shaped like
Supabase's real ones.

### No browser holds the customer list
Searching happens in the database (`admin_search_customers()`): matching, filtering, sorting, and
a 3-character minimum, with LIKE wildcards escaped. The admin's browser only ever sees the
customers a search matched. Customers load only their own record and their 5 latest entries;
their full history loads a page at a time, only if they open it.

### A read-only AI assistant
"Ask the ledger" runs Claude in a Supabase Edge Function. The API key never reaches the browser.
The model can call only a fixed allowlist of `assistant_*` Postgres functions. They're `STABLE`,
so Postgres rejects any write inside them. They run as the admin's own login, under RLS, never
the service-role key. They never return email addresses. Every answer lists the lookups it used,
so the owners can check where a number came from. `assistant_tools.test.sql` verifies the
functions are read-only and admin-only.

### A quarterly recap that's safe to share
In January, April, July, and October, customers with at least 3 visits in the quarter just ended
get a card of it: gallons filled, visits, plastic bottles skipped, favorite refill day. When they
post it, the shop gets word of mouth (the owners pair it with an in-store deal: free gallons for
keeping it on your story for 12 hours). It works everywhere the app does: the website, the iOS
home-screen app, and the Android app.
- **Nothing on it identifies the customer:** no name, email, customer number, or balance. The
  tests read back every string drawn on the card and check.
- **Only your own numbers.** `my_season_stats()` runs as the caller, under RLS. But RLS lets the
  admin read every row, so it also limits itself to the caller's own record; otherwise the admin's
  "recap" would be the whole shop's. It counts a visit the same way the assistant does.
  `season_recap.test.sql` checks that another customer's rows stay invisible and the admin gets
  zeros.
- **Sharing is always the customer's tap.** The card is drawn on a 1080×1920 `<canvas>` (an
  Instagram story) from the theme's color tokens, with no drawing library, and previewed first.
  Browsers hand it to the phone's share sheet through the Web Share API, or save a PNG where they
  can't share files. The Android app's webview can do neither, so there the app writes the PNG to
  its private cache folder and opens Android's own share sheet on it (Capacitor's Filesystem and
  Share plugins, through the app's FileProvider, with no storage permission).

<img src="docs/screenshots/recap-card.png" alt="A quarterly recap card: Your Oct–Dec 2026 at Variety H2O, 142 gallons filled, 12 visits, 1,075 plastic bottles skipped, Saturdays as the favorite refill day, customer since March 2024, and varietyh2o.com" width="240">
<img src="docs/screenshots/recap-share-android.png" alt="The Android app's share sheet over the recap screen: Sharing image, with a thumbnail of the card, the card's text, and apps to share to" width="240">

*Left, a made-up customer's card. Right, the Android app handing a test account's card to
Android's share sheet (emulator, build 7).*

### Error reports that can't identify a customer
Production errors from the website and the Android app go to Sentry, minus anything that could
say whose they were: no user, IP address, cookies, headers, or console output, and every
remaining string is scrubbed of email addresses and URL query strings (Supabase filters live
there). That scrubbing has its own tests, and every one of Sentry's data-collection settings is
set off explicitly: Sentry 11 turned several on by default, which the old settings would have
let through. Each report names the commit it came from, so Sentry can
point at the change that likely caused it. Production builds upload source maps for readable stack
traces, then delete them, so the site never serves them. Development, tests, and preview builds
send nothing. Sentry itself loads only after the page has finished loading; errors before then
are queued and sent once it's ready.

### Layout by window size, not device
Phone, tablet, and desktop layouts come from the actual window size (`useSizeClass()`), not
user-agent sniffing. A resized browser window or an iPad in split view gets the right layout.
On phones and tablets the tabs sit under the logo on the web (clear of the hosting badge in the
bottom corner) and at the bottom in the Android app; desktop puts them in a top bar.

### A first load that's only what the page needs
Every visit starts on the menu or a customer's Home, so only those ship with the app. Every other
screen loads its own small file when first opened: sign-in, history, location, settings, and the
admin's counter, assistant, and menu editor (fetched in the background once the admin signs in).
Error reporting loads after the page does. That cut the first download from 680 kB to 523 kB
(198 kB to 153 kB compressed); most of the rest is React and the Supabase client. The font is
served from the site, not Google Fonts, so nothing third-party blocks the first paint, and the
logo comes in sizes that match where it's drawn.

<p>
  <img src="docs/screenshots/tablet-menu.png" alt="The menu on a tablet" width="340">
  <img src="docs/screenshots/desktop-home.png" alt="A customer's balance and history on desktop" width="480">
</p>

## Testing

- **275 unit and component tests** (Vitest + React Testing Library) against a hand-built fake of
  the Supabase client, so they never touch real data. They include automated accessibility checks
  (axe-core) of the screens behind sign-in, which Lighthouse can't reach.
- **9 SQL test suites** for what the client can't check: RLS, grants, and the security-sensitive
  functions. Each seeds synthetic data and rolls back. One replays the attacks from a security
  review (all blocked) so they stay blocked.
- **Evals for the assistant:** 27 owner questions with known answers, 8 of them attempts to make
  it write, leak emails, or follow instructions planted in customer names and notes. The real
  model answers through the real tools against a synthetic store in an in-memory Postgres; the
  expected answers are checked against that store on every pull request, and the paid model run
  is started by hand.
- **CI on every pull request** (GitHub Actions) runs lint, unit tests, and the build. It also
  builds the database from `schema.sql` twice on plain Postgres, proving it re-runs, then runs
  every SQL suite.
- **Every pull request gets a Netlify Deploy Preview.** Production deploys are manual.
- **Dependabot** opens grouped dependency updates monthly, and security fixes as they come; each
  runs through the same CI.
- **Database migrations are checked against live data** inside a transaction that rolls back:
  rehearsed beforehand for larger changes, and verified right after applying for every change.

## Tech stack

React 19, Vite, React Router · Supabase (Postgres, Auth, Realtime, Edge Functions) · Capacitor 8
(Android) · Netlify · Resend · Claude API · Sentry · Vitest, React Testing Library · GitHub Actions

## How it was built

Built in 2026 by Rasesh Kansagra for the family business, working with Claude Code as an AI pair
programmer. Claude Code worked against the live services through MCP servers (Supabase, Netlify,
Sentry) and browser automation, opening each change as a pull request. Every decision involving
customer data, money, or production was the owner's call, and Claude's access to the live
database is read-only, so the owner applies every migration.
[ROADMAP.md](ROADMAP.md) records each decision and why, including the ones that were tried and
reversed, from replacing the paper cards to the architecture audit that shaped the current design.

## For developers

```bash
npm install
cp .env.example .env   # set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): code map, data flow, tests, and conventions.
- [SUPABASE_SETUP.md](SUPABASE_SETUP.md): database, auth, and email setup.
- [ROADMAP.md](ROADMAP.md): what's next and what's been decided.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
