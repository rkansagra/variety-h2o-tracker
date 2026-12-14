# Backups and restore

The database is on Supabase's free plan, which has no backups. A GitHub Action
(`.github/workflows/backup.yml`) backs it up every night instead (ROADMAP item M).

## What a backup holds

- **Everything in the app's tables** (`public` schema): customers, balances, the whole ledger, the
  menu, store info, and the menu change log, plus where the customer-number sequence continues.
- **The live schema** of those tables (`schema.sql` in the backup), for comparison. Restores use
  the repo's `supabase/schema.sql`.
- **Not the logins** (Supabase's `auth` schema): the backup login isn't allowed to read them.
  After a restore, customers sign in again with their email code and `link_my_profile()` links
  them to their record by email, as it does for any first sign-in. The admin login is re-created
  with the bootstrap step in `SUPABASE_SETUP.md` (section 4).

Each night's file is encrypted with the owners' **age** public key
(`.github/backup-recipient.txt`) before it's stored, and kept for 90 days as a private artifact of
the private VH2O repo (Actions, the **Backup** workflow, a run, **Artifacts**). Only the matching
private key can open it. The run's summary lists row counts per table, never data.

## One-time setup

1. **Make the key pair** (on the owner's computer, never in the repo):
   ```sh
   winget install FiloSottile.age     # once
   age-keygen -o vh2o-backup-key.txt
   ```
   The file's `# public key: age1...` line is the public key: it goes in
   `.github/backup-recipient.txt`. The whole file is the private key. Keep it in the password
   manager and on the company Google Drive (next to the Android release key). Without it, no
   backup can be read.
2. **Create the backup login.** `supabase/schema.sql` creates `backup_reader` (read-only, tested
   by `supabase/tests/backup_role.test.sql`). Give it a password in the Supabase SQL editor; the
   password is never written anywhere else:
   ```sql
   alter role backup_reader password '<a long random password>';
   ```
3. **Add the GitHub secret** `SUPABASE_BACKUP_DB_URL` (repo Settings, Secrets and variables,
   Actions). Use the **session pooler** address from the Supabase dashboard (**Connect**, Session
   pooler), with the user changed to `backup_reader.<project-ref>`:
   ```
   postgresql://backup_reader.<project-ref>:<password>@<session-pooler-host>:5432/postgres?sslmode=require
   ```
4. **Run it once by hand** (Actions, Backup, Run workflow) and check the summary's row counts.
   GitHub emails the repo owner when a scheduled run fails.

## Restoring

Work in a private folder, and delete the decrypted files when you're done: they hold every
customer's name, email, and balance.

1. **Get and decrypt a backup.**
   ```sh
   gh run list --workflow backup.yml --limit 5              # pick a run
   gh run download <run-id>                                 # gets vh2o-backup-<stamp>.tar.gz.age
   mkdir restore
   age -d -i vh2o-backup-key.txt vh2o-backup-<stamp>.tar.gz.age | tar -xz -C restore
   cat restore/manifest.txt                                 # date, repo commit, row counts
   ```
   On Windows, winget puts `age` in `%LOCALAPPDATA%\Microsoft\WinGet\Links\`; a terminal opened
   after installing it finds it by name. The first backup
   (`vh2o-backup-2026-11-27T1727Z`) predates the `INSERT` format and needs `psql` to load.
2. **Pick the target.** Restore into a **new** Supabase project, even after a disaster. Then
   compare it with what's left of the old one before switching the app over. Never load a
   backup on top of live data.
3. **Load it** in the new project's **SQL editor** (Supabase dashboard; nothing to install). Run
   each of these as its own query, in order, waiting for "Success" each time:
   1. The contents of `supabase/schema.sql`.
   2. The contents of `restore/data.sql`. It's plain `INSERT`s, and it switches on `replica` mode
      for itself, which turns off triggers and foreign-key checks while it loads: the menu change
      log doesn't log the restore, and rows load in any order.
   3. `supabase/schema.sql` again. This run clears login links that point at logins the new
      project doesn't have.

   Use `supabase/schema.sql` from the commit named in `manifest.txt`
   (`git show <commit>:supabase/schema.sql`) if the schema has changed since. With `psql` 17
   installed, the same three steps work from a terminal:
   `psql "$TARGET" -v ON_ERROR_STOP=1 -f <file>`, using the new project's session-pooler
   connection string as `$TARGET`.
4. **Check it**: compare the row counts with `manifest.txt`, and spot-check a few balances
   against their ledger (`select legacy_id, gallons from profiles order by legacy_id limit 5`).
5. **Switch the app over** (only for a real recovery):
   - Auth settings from `SUPABASE_SETUP.md` section 3: Resend SMTP, the code-only email
     templates, Google sign-in, redirect URLs.
   - The admin login (section 4), the assistant's Edge Function and its API key secret
     (section 8), the welcome-email Edge Function and its Resend key secret
     (section 8a), and a new `backup_reader` password plus the GitHub secret.
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Netlify, then a production deploy. The
     Android app has the old address built in, so it needs a new release.

## Rehearsals

A restore that's never been tried isn't a backup. Rehearse into a scratch project after any
change to the backup or the schema, and at least once a year. Log each one here.

| Date | Backup | Target | Result |
|---|---|---|---|
| 2026-11-27 | `vh2o-backup-2026-11-27T2119Z` (run 46069364604) | Scratch project, SQL editor | Passed. Customers, balances, ledger, and menu matched live exactly (row counts, totals, and hashes of every row). Found and fixed: pg_dump's `estrict` lines broke the SQL editor (now stripped by the workflow). The customer-number sequence restored one lower than live, because live had handed out #732 to an Add customer that failed; harmless, since no customer has #732. |
