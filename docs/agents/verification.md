# Verification

leshrac has no screen. What a person sees is what the commands print, their exit code, and `look`'s report page.

## Launch

In a clone of a moved site, build and serve it as its `docs/agents/verification.md` § Launch says.

## Doctor

- **`Executable doesn't exist`**: Chromium is missing: `pnpm exec playwright install --only-shell chromium`.
- **An error naming a phone variable**: the site's number is not in the environment; its `.env` holds it.

## Drive

From the site's folder, with `<leshrac>` this worktree:

```sh
node --env-file-if-exists=.env <leshrac>/src/cli.ts verify <address>   # the same counts as before the change
node --env-file-if-exists=.env <leshrac>/src/cli.ts look <address>     # reads the live site too
```

`capture` and `import` write into the site: run them in a throwaway clone of it.

## Evidence

The last lines of each command and its exit code, without the site's name or address: pull requests here are public.
`look`'s report (`leshrac/report/index.html` in the site) shows a real site: it stays on this machine.

## Cleanup

`fuser -k <port>/tcp`, with the port the site was served on, and delete any throwaway clone.

## Feature map

- **`verify`, `src/behaviour.ts`, `src/lib.ts`**: `verify` on a real site, unchanged counts; the tests' `Mistake`s all caught.
- **`look`**: `look` on a real site; open the report and check that each flagged section really differs.
- **`capture`**: in a throwaway clone, `capture`, then `git diff --stat leshrac/baseline` shows only what the live site changed.
- **`import`**: in a throwaway clone, `import --force`, then the site's `pnpm check && pnpm build`.
- **`.github/workflows/site.yml`**: a site's pull request that names the new commit; nothing here runs it.
