import { writeFile } from "node:fs/promises";
import { readBehaviour, type Behaviour } from "./behaviour.ts";
import { folder, get, load, masker, pool, probe, readPage, stable, type Page, type Probe, type Site } from "./lib.ts";

// Holds a candidate site to the saved copy: `leshrac verify <origin>`. Exit 1 on any difference that
// `exceptions.json` does not explain ({ "<check>": "why" }). With --update, what the pages say and do becomes the new
// saved copy, so a pull request shows the change; published addresses and files are still held to the old one.
const update = process.argv.includes("--update");
const target = process.argv.slice(3).find((one) => !one.startsWith("--"));
if (!target) throw new Error("Usage: leshrac verify <origin> [--update]");
const to = new URL(target).origin;
/** A site with one footer for desktop and one for phones has the same button twice: count it once. */
const once = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map(stable))].sort() : value);
const read = <T>(file: string) => load<T>(`baseline/${file}`);
const site = await load<Site>("site");
const mask = masker(site);
const exceptions = await load<Record<string, string>>("exceptions").catch((error: NodeJS.ErrnoException) => {
  if (error.code === "ENOENT") return {} as Record<string, string>;
  throw error;
});
const [pages, urls, media, behaviour] = await Promise.all([
  read<Record<string, Page & { status: number }>>("pages"),
  read<{ listed: string[]; redirects: Probe[]; legacy: Probe[]; attachments: Probe[]; robots: string }>("urls"),
  read<{ path: string; type: string }[]>("media"),
  read<Record<string, Behaviour>>("behaviour"),
]);

let checks = 0;
const failures: string[] = [];
const used = new Set<string>();
function same(check: string, expected: unknown, actual: unknown) {
  checks++;
  const [a, b] = [stable(expected) ?? "undefined", stable(actual) ?? "undefined"].map(mask) as [string, string];
  if (a === b) return;
  if (exceptions[check]) { used.add(check); return; }
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  const cut = (text: string) => text.slice(Math.max(0, at - 30), at + 90);
  failures.push(`${check}\n    was  …${cut(a)}\n    now  …${cut(b)}`);
}

const [robots, listed] = await Promise.all([
  get(`${to}/robots.txt`).then((r) => r.text()),
  (async function walk(path: string): Promise<string[]> {
    const response = await get(to + path);
    if (!response.ok) return [`${path}: ${response.status}`];
    const xml = await response.text();
    const found = [...xml.matchAll(/<loc>\s*([^<\s]+)/g)].map((match) => new URL(match[1]!).pathname);
    return xml.includes("<sitemapindex") ? (await Promise.all(found.map(walk))).flat() : found;
  })("/sitemap.xml"),
]);
listed.sort();
const paths = [...new Set([...Object.keys(pages), ...(update ? listed : [])])].sort();

const [current, driven] = await Promise.all([
  pool(paths, 4, async (path) => {
    const response = await get(to + path);
    // The new site may call itself by its own preview address: only links and tags of the page are compared by it.
    return [path, { status: response.status, ...(response.status === 200 && readPage(await response.text(), site, to)) }] as const;
  }),
  readBehaviour(to, site.behaviour && update ? paths : Object.keys(behaviour), site),
  pool(urls.redirects, 3, async (was) => same(`redirect ${was.path}`, was, await probe(to, was.path, site.probeQuery))),
  pool([...urls.legacy, ...urls.attachments], 3, async (was) => {
    if (was.status < 400) same(`legacy ${was.path}`, was, await probe(to, was.path));
  }),
  pool(media, 6, async (file) => {
    const response = await get(to + encodeURI(decodeURI(file.path)), { method: "HEAD" });
    same(`file ${file.path}`, 200, response.status);
  }),
]);
for (const [path, now] of current) same(`${path} status`, 200, now.status);
if (update) {
  const save = (file: string, data: unknown) => writeFile(`${folder}/baseline/${file}.json`, mask(JSON.stringify(data, null, 2)) + "\n");
  if (!failures.length) await Promise.all([save("pages", Object.fromEntries(current)), save("behaviour", driven), save("urls", { ...urls, listed, robots })]);
} else {
  for (const [path, now] of current)
    for (const key of Object.keys(now) as (keyof Page)[]) if (key in pages[path]!) same(`${path} ${key}`, pages[path]![key], now[key as keyof typeof now]);
  same("robots.txt", urls.robots.trim(), robots.trim());
  same("sitemap", urls.listed, listed);
  for (const [path, was] of Object.entries(behaviour))
    for (const key of Object.keys(was) as (keyof Behaviour)[]) same(`${path} behaviour.${key}`, once(was[key]), once(driven[path]?.[key]));
  for (const check of Object.keys(exceptions)) if (!used.has(check)) failures.push(`${check}\n    has an exception that no longer excepts anything`);
}
if (failures.length) console.log(failures.map((failure) => `✗ ${failure}`).join("\n"));
console.log(`${checks} checks, ${failures.length} failed, ${used.size} excepted${update && !failures.length ? ": saved copy updated" : ""}`);
process.exitCode = failures.length ? 1 : 0;
