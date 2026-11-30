# Security policy

Variety H2O is a rewards app for one water and ice cream store in Tucson, Arizona: a web app at
[varietyh2o.com](https://varietyh2o.com), an Android app, and a Supabase (Postgres) backend.

## Reporting a vulnerability

Please email **gkcompany2019@gmail.com** with "Security" in the subject line. Include:

- what you found and where (a URL, screen, or file),
- the steps to reproduce it,
- what an attacker could do with it.

Please don't open a public issue, and don't share the problem until it's fixed. This is a small
business, not a security team: we'll reply as soon as we can, usually within a week, and tell you
when it's fixed. There is no bug bounty.

## Scope

In scope:

- the web app at varietyh2o.com and the Android app (`com.varietyh2o.app`),
- the database rules: row-level security, the admin-only functions, and the read-only
  "Ask the ledger" assistant (`supabase/`),
- the code in this repository.

Out of scope: denial of service, spam or social engineering of staff or customers, and the
services the app links to (Supabase, Netlify, Google, Facebook, online ordering).

## Testing rules

The live app holds real customers' balances and contact details. Please test against your own
copy (`supabase/schema.sql` builds the whole database from scratch; see `SUPABASE_SETUP.md`), not
the live site. Never read, change, or delete another person's data. If you reach it by accident,
stop, and tell us what you saw.

## Supported versions

Only the latest release is supported: what's live at varietyh2o.com and the newest Android build
on Google Play. Fixes ship there; older builds aren't patched.
