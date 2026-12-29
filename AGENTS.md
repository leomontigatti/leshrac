# leshrac: guide for agents

What it does and how to run it: [`README.md`](README.md). Checks: `pnpm check && pnpm test`.

- **This repository is public.** Never name a site it moved, its business, people or phone number: not in code, tests, commits, issues
  or pull requests. Site settings and saved copies live in that site's own private repository. Test data is made up (`test/shop.ts`).
- A new kind of mistake a migration can make gets a `Mistake` in `test/shop.ts` and a test that `verify` or `look` catches it.
- `capture`, `verify` and `look` only read. They must never send a hit to Google or a record to a site's database.
- `site.yml` runs in every site's pull requests with that site's secret: pin actions by commit, and keep `permissions` read-only.
