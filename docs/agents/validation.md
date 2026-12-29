# Validation

## As you go

`node --test --test-name-pattern "<part of the name>"` runs one test.

## Before committing

1. `pnpm check`
2. `pnpm test` (needs Chromium: `pnpm exec playwright install --only-shell chromium`)

A change to what `verify`, `look` or `behaviour` accept also runs on a real site: `verification.md` § Drive.
