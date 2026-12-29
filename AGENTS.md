# leshrac: guide for agents

Moves WordPress sites to Astro and checks them on every pull request. What it does and how to run it: [`README.md`](README.md).
Skills and review tools are the shared workflow at `~/.agents/workflow`; this repository keeps only its own facts.

## Every task

- **This repository is public.** Never name a site it moved, its business, people or phone number: not in code, tests, commits, issues
  or pull requests. Site settings and saved copies live in that site's own private repository. Test data is made up (`test/shop.ts`).
- **Implementing** (a feature, a fix, any code change): use the `implement` skill before editing.
- **Merging** is the owner's. Pushing a branch and opening a pull request are fine.
- **English** everywhere: code, comments, commits, pull requests, docs. Words with one meaning here: [`GLOSSARY.md`](GLOSSARY.md).

## Rules for the code

- A new kind of mistake a migration can make gets a `Mistake` in `test/shop.ts` and a test that `verify` or `look` catches it.
- `capture`, `verify` and `look` only read. They must never send a hit to Google or a record to a site's database.
- `site.yml` runs in every site's pull requests with that site's secret: pin actions by commit, and keep `permissions` read-only.

## When routed

- **Checks**: [`validation.md`](docs/agents/validation.md). **Running it on a site**: [`verification.md`](docs/agents/verification.md).
- **Review** (what needs the full one, what to ask): [`review.md`](docs/agents/review.md).
- **Issues**: [`issue-tracker.md`](docs/agents/issue-tracker.md). **Pull requests**: [`pull-requests.md`](docs/agents/pull-requests.md).
