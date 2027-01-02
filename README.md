# leshrac

Moves a WordPress site to Astro on Cloudflare Workers without changing what ads, search and measurement depend on, then keeps
checking it on every pull request.

This repository is the tool. Each site has a repository of its own, with its settings and saved copy in a `leshrac/` folder.

```sh
git clone https://github.com/leomontigatti/leshrac && cd leshrac
pnpm install && pnpm exec playwright install --only-shell chromium
```

Then, in the site's repository (`leshrac` stands for `node <path to this clone>/src/cli.ts`):

```sh
leshrac capture                   # saves what the live site does today into leshrac/baseline/
leshrac import                    # writes its pages into the Astro project, without the page builder
leshrac verify <origin>           # holds any address to the saved copy; exit 1 on a difference
leshrac verify <origin> --update  # a requested change: what the pages say now becomes the saved copy
leshrac look <new> [old]          # compares how the pages look, section by section, into leshrac/report/
```

## Moving a site

1. **Settings.** Write `leshrac/site.json`. The types say what each field is: `Site` in [`src/lib.ts`](src/lib.ts), `Import` in
   [`src/import.ts`](src/import.ts), `Look` in [`src/look.ts`](src/look.ts); [`test/shop.ts`](test/shop.ts) has a small example.
2. **Capture**, and again just before the cutover. Digits of the numbers in `phones` (names of environment variables) are saved as dots.
3. **Import.** Each page becomes a short `.astro` file. Repeated blocks become components, sections that several pages share are
   written once, pictures are taken from their originals for the build to resize, and business facts (hours, address, payments)
   become references to `src/site.ts`. It is tried with Divi; another builder needs other selectors.
4. **Build** by hand or by agent what the import leaves: the components it names, header, footer and base styles.
5. **Verify** and **look** until they pass. An intended difference goes in `leshrac/exceptions.json` as `{ "<check name>": "why" }`,
   or in `look.accept` for the visual ones. One that no longer excepts anything fails too.
6. **Cut over**, then verify the production address.

The move reproduces the site as it is, its look included: that is what `verify` and `look` can check. What the original could do
better is written down on the way and proposed afterwards, each improvement as a change of its own. A new look is not one of them: it
is done only when someone asks for it.

`verify` compares, per page: status, title, description, canonical, robots, Open Graph, headings, text, JSON-LD, links, form
fields and Google tags. For the site: redirects with their query string, every uploaded file and its attachment address, sitemap
and robots.txt. In a real browser: the visit's REF, the dataLayer events, each WhatsApp link and what it records.

Nothing compares PageSpeed, resized image copies no page uses, or the form's delivery. `look` loads the pages' Google Fonts and
blocks every other host, so a widget served from elsewhere does not show. The browser runs send nothing to Google or to the site's database.

## On every pull request

[`site.yml`](.github/workflows/site.yml) is the workflow the sites share: no keys or WhatsApp number in the files, types, build,
optional site browser tests, `verify`, `look`. [`preview.yml`](.github/workflows/preview.yml) then puts a preview's address on the
pull request. Each explains how to call it.
A site moves to a newer version by changing the commit it names.

To add browser tests, define `test:browser` in the site's `package.json`. The workflow runs it from the site root once the local
preview is ready, before `verify`. `PREVIEW` gives the preview URL and `LESHRAC` the absolute path to the tool checkout.
A failing script fails the checks. Intercept requests that would send analytics, deliver messages or write to a live database.

## On every merge

The checks run again on `main`, and [`publish.yml`](.github/workflows/publish.yml) publishes the build they passed: one at a time, only
the newest commit, and then it verifies the live address. If anything fails it opens an issue. It never rolls back by itself.
