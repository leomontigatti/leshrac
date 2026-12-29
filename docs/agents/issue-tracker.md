# Issue tracker: GitHub

Issues live in GitHub, through the `gh` CLI. They are public: the rule in `AGENTS.md` on names binds them. A problem that can only be
told by naming a site goes in that site's own repository.

## Conventions

- **Read**: `gh issue view <n>` for the body, then `gh issue view <n> --comments`.
- **Create**: `gh issue create --title "..." --body-file <file>`, with `--parent <spec>` for a ticket.
- **A spec's open tickets**:
  `gh issue view <spec> --json subIssues --jq '.subIssues.nodes[] | select(.state == "OPEN") | .number'`.
- **An issue's open blockers**:
  `gh issue view <n> --json blockedBy --jq '[.blockedBy.nodes[] | select(.state == "OPEN") | .number]'`.
- **Start**: an issue with an assignee is taken. Otherwise `gh issue edit <n> --add-assignee @me`.

## Labels

The set and triage are shared (`~/.agents/workflow/labels/README.md`); there are no extra labels.
`priority:urgent` is for a check that passes a broken site, a command that sends something to a live site or to Google, and a phone
number or secret that gets saved. A race that a second run fixes is `priority:later` at most.

## Closing an issue

Built: the merged pull request's body says `Closes #N`, one line per issue. Not built:
`gh issue close <n> --reason "not planned"`, with a comment saying why.

## Ticket operations

A ticket is a native sub-issue of its spec, with the spec's priority and type and a `## Test seams` section. Blocking is GitHub's
relation: `gh issue edit <ticket> --add-blocked-by <other>`.

## PRD workflow

The spec is an issue whose modules and seams section names the calls the behaviour is tested through.
