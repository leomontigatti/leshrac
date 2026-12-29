# Glossary

- **Site** (`Site`, `leshrac/site.json`): one WordPress site being moved, with a private repository of its own.
- **Saved copy** (`leshrac/baseline/`): what the live site did when it was captured. `verify` holds a preview or the live site to it.
- **Exception** (`leshrac/exceptions.json`, `look.accept`): a difference someone accepted, with the reason. One that excepts nothing fails.
- **Fact** (`Import.facts`): a text the customer may ask to change (hours, address), kept once in the site's `src/site.ts`.
- **Visit** (`behaviour`): one browser session as the ads see it: its REF, its click id and the events it sends.
- **Mistake** (`Mistake` in `test/shop.ts`): one way a migration goes wrong, built into the made-up shop so a test proves it is caught.
- **Cutover**: the moment the domain moves from WordPress to the Worker.
