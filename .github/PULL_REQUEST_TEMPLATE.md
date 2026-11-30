## What and why

<!-- What changes for customers, staff, or the code, and why. Link the ROADMAP.md item if there is one. -->

## How it was tested

<!-- CI covers lint, tests, build, and the database tests. List the manual checks too
     (admin login, code sign-in and linking, gallons credit/debit, adding a customer, native-only flows). -->

## Checklist

- [ ] `npm run lint`, `npm test`, and `npm run build` pass
- [ ] DOM ID changes are reflected in `TEST_IDS.md` (they break tests)
- [ ] Database changes are in `supabase/schema.sql`, and security changes (RLS, admin checks,
      grants) have a `supabase/tests/*.test.sql` test
- [ ] Assistant prompt, tool, or model changes had a paid eval run (`npm run eval:assistant`)
- [ ] Prices or store info changed only against the real source (e.g. a POS export)
- [ ] `ROADMAP.md` is updated if an item shipped
- [ ] Nothing private (customer data, keys, owner notes) — this repo is mirrored publicly

<!-- Each push to an open PR builds a Netlify Deploy Preview, which costs build credits.
     Batch commits, and put [skip netlify] in the head commit's message when a preview isn't needed. -->
