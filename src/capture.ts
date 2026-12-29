import { mkdir, writeFile } from "node:fs/promises";
import { Resolver } from "node:dns/promises";
import { readBehaviour } from "./behaviour.ts";
import { folder, get, load, masker, pool, probe, readPage, type Site } from "./lib.ts";

// Freezes what the live WordPress site does today. Reads only.
const site = await load<Site>("site");
const mask = masker(site);
const { origin } = site;
const out = `${folder}/baseline`;

async function sitemapPaths(url: string): Promise<string[]> {
  const xml = await (await get(url)).text();
  const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)/g)].map((match) => match[1]!);
  if (!xml.includes("<sitemapindex")) return urls.map((u) => new URL(u).pathname);
  return (await Promise.all(urls.map(sitemapPaths))).flat();
}

type Media = { source_url: string; link: string; mime_type: string; alt_text: string };
async function rest<T>(route: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const response = await get(`${origin}/wp-json/wp/v2/${route}?per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`${route}: ${response.status}`);
    pages = Number(response.headers.get("x-wp-totalpages") ?? 1);
    items.push(...((await response.json()) as T[]));
  }
  return items;
}

async function dns() {
  const { hostname } = new URL(origin);
  const resolver = new Resolver();
  const ask = (type: string, host = hostname) => resolver.resolve(host, type).catch(() => []);
  const [NS, A, AAAA, MX, TXT, CAA, WWW, DMARC] = await Promise.all([
    ask("NS"), ask("A"), ask("AAAA"), ask("MX"), ask("TXT"), ask("CAA"), ask("CNAME", `www.${hostname}`), ask("TXT", `_dmarc.${hostname}`),
  ]);
  return { NS, A, AAAA, MX, TXT, CAA, WWW, DMARC, note: "Public lookups cannot list a zone: get the full export from the DNS host (DKIM selectors above all)." };
}

/** The published container is public: its tags and what fires them, as data. */
async function gtm() {
  if (!site.gtm) return null;
  const js = await (await get(`https://www.googletagmanager.com/gtm.js?id=${site.gtm}`)).text();
  const from = js.indexOf("{", js.indexOf("var data ="));
  let depth = 0, quoted = false, end = from;
  for (; end < js.length; end++) {
    const char = js[end];
    if (quoted) { if (char === "\\") end++; else if (char === '"') quoted = false; continue; }
    if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) break;
  }
  const { version, tags, predicates, rules } = JSON.parse(js.slice(from, end + 1)).resource;
  return { version, tags, predicates, rules };
}

const started = Date.now();
const [listed, wpPages, media] = await Promise.all([sitemapPaths(`${origin}/sitemap.xml`), rest<{ link: string }>("pages"), rest<Media>("media")]);
const paths = [...new Set([...listed, ...wpPages.map((page) => new URL(page.link).pathname)])].sort();
const [pages, redirects, legacy, files, attachments, robots, tagManager, records, behaviour] = await Promise.all([
  pool(paths, 4, async (path) => {
    const response = await get(origin + path);
    return [path, { status: response.status, ...readPage(await response.text(), site, origin) }] as const;
  }),
  pool(site.redirects, 2, (path) => probe(origin, path, site.probeQuery)),
  pool(site.legacy, 2, (path) => probe(origin, path)),
  Promise.resolve(media.map((m) => ({ path: new URL(m.source_url).pathname, type: m.mime_type, alt: m.alt_text }))),
  pool(media.map((m) => m.link.replace(origin, "")), 4, (path) => probe(origin, path)),
  get(`${origin}/robots.txt`).then((r) => r.text()),
  gtm(),
  dns(),
  readBehaviour(origin, paths, site),
]);
await mkdir(out, { recursive: true });
const save = (file: string, data: unknown) => writeFile(`${out}/${file}.json`, mask(JSON.stringify(data, null, 2)) + "\n");
await Promise.all([
  save("pages", Object.fromEntries(pages)), save("urls", { listed: listed.sort(), redirects, legacy, attachments, robots }),
  save("media", files), save("gtm", tagManager), save("dns", records), save("behaviour", behaviour),
]);
console.log(`${paths.length} pages, ${redirects.length} redirects, ${files.length} files → ${out} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
