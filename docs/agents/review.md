# Review

leshrac is what says a moved site is safe to publish, and its workflow runs in every site's repository. A mistake here is repeated
on every site: a check that passes when it should not, or a real phone number in a repository.

## Full review

- **The shared workflow**: `site.yml` receives each site's secret.
- **What the checks accept**: `verify`, `look`, and the browser runs in `behaviour.ts`, which must also send nothing to anyone.
- **Hiding phone numbers**, and reading pages: `lib.ts`, and `capture` and `import`, which save what they read.
- **The gates**: every workflow, and this file.

```review-paths
full workflows: ^\.github/workflows/
full what the checks accept: ^src/(verify|look|behaviour)\.ts$
full phone numbers and page reading: ^src/(lib|capture|import)\.ts$
full the gates: ^docs/agents/review\.md$
quiet: ^\.github/(dependabot\.yml|pull_request_template\.md)$
quiet: ^\.gitignore$
quiet: ^t3\.json$
```

## Always ask

- Anything that makes a check accept more: a higher threshold, an ignored field, a blocking step made reported only.
- Any request a command would make beyond reading (GET, HEAD) the site, its fonts, its public DNS records and its public Tag Manager
  container.
- A new secret, permission or trigger in `site.yml`.

## Hotspots

Where this has been hurt: two pages compared with fallback fonts, giving false differences; a threshold too loose to see a grey
background turn pink; a cookie read at the site root instead of the page's address; an import that wrote files the site did not need.

**Who acts concurrently**: requests run several at a time (`pool`) against one live site, and `look` opens several browser pages.
Nothing else writes the site's folder while a command runs.

## Breadth

- **Every site.** A new check or setting passes, or has a default, on a site whose `site.json` does not name it.
- **Every command.** `capture` and `verify` read pages through the same functions: a change to what is read needs the saved copies
  captured again, and the pull request says so.
- **Docs.** `README.md` and the comment on top of `site.yml`.

## One-way doors

- Anything pushed here is public for good, even after a rewrite: a site's name, a number, a secret.
