import { mkdir, rm, writeFile } from "node:fs/promises";
import pixelmatch from "pixelmatch";
import { chromium, type Browser } from "playwright";
import { PNG } from "pngjs";
import { folder, load, pool, type Site } from "./lib.ts";

// How the pages look on two addresses, section by section: `leshrac look <new> [old]`. The old one is the live
// site unless given, so after launch the same command compares a preview with what is published.
// Writes leshrac/report/index.html. Exit 1 when a section differs by more than the site's limit.
type Look = {
  /** The parts of a page that are compared, in page order. One selector for both sites. */
  sections: string;
  /** Left blank on both: what changes by itself. */
  mask?: string[];
  /** Taken out on both: what floats over the page. */
  hide?: string[];
  widths?: number[];
  /** The largest share of changed pixels that passes, in percent, and of difference in height, in pixels. */
  limit: { pixels: number; height: number };
  /** Differences someone accepted: "<page> <width> <section number>", with * for any → why. */
  accept?: Record<string, string>;
};
const fonts = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"];
type Part = { label: string; image: PNG };

const [fresh, given] = process.argv.slice(3);
if (!fresh) throw new Error("Usage: leshrac look <new origin> [old origin]");
const site = await load<Site & { look: Look }>("site");
const { look } = site;
const old = (given ?? site.origin).replace(/\/$/, "");
const now = fresh.replace(/\/$/, "");
const paths = Object.keys(await load<object>("baseline/pages"));
const out = `${folder}/report`;

const style = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}
${look.hide?.length ? `${look.hide.join()}{display:none!important}` : ""}
${look.mask?.length ? `${look.mask.join()}{visibility:hidden!important}` : ""}`;

async function capture(browser: Browser, origin: string, path: string, width: number): Promise<Part[]> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce", hasTouch: width < 700, isMobile: width < 700 });
  try {
    const page = await context.newPage();
    // Only the site itself and its fonts: nothing may reach Google's tags or the click log.
    await page.route("**/*", (route) => {
      const request = route.request();
      const { origin: from } = new URL(request.url());
      return request.method() === "GET" && (from === origin || fonts.includes(from)) ? route.continue() : route.abort();
    });
    const response = await page.goto(origin + path, { waitUntil: "load", timeout: 45_000 });
    if (response?.status() === 404) return []; // a page only one of them has
    if (!response?.ok()) throw new Error(`${origin + path}: ${response?.status()}`);
    await page.addStyleTag({ content: style });
    // Lazy pictures load as the page scrolls past them.
    await page.waitForLoadState("networkidle");
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((done) => setTimeout(done, 60)); }
      await Promise.all([...document.images].map((image) => {
        image.loading = "eager";
        return Promise.race([image.decode().catch(() => {}), new Promise((done) => setTimeout(done, 5000))]);
      }));
      await document.fonts.ready;
      scrollTo(0, 0);
    });
    await page.waitForTimeout(400);
    const boxes = await page.evaluate((selector) => [...document.querySelectorAll(selector)].map((node) => {
      const { top, height } = node.getBoundingClientRect();
      const label = node.querySelector("h1,h2,h3")?.textContent ?? node.tagName.toLowerCase();
      return { top: Math.round(top + scrollY), height: Math.round(height), label: label.replace(/\s+/g, " ").trim().slice(0, 60) };
    }), look.sections);
    const whole = PNG.sync.read(await page.screenshot({ fullPage: true, animations: "disabled" }));
    return boxes.filter((box) => box.height > 0).map(({ top, height, label }) => {
      const image = new PNG({ width: whole.width, height: Math.max(1, Math.min(height, whole.height - top)) });
      PNG.bitblt(whole, image, 0, top, image.width, image.height, 0, 0);
      return { label, image };
    });
  } finally {
    await context.close();
  }
}

/** The same picture with white below, so that two of different height can be compared. */
function tall(image: PNG, height: number): PNG {
  const padded = new PNG({ width: image.width, height });
  padded.data.fill(255);
  PNG.bitblt(image, padded, 0, 0, image.width, image.height, 0, 0);
  return padded;
}

type Row = { id: string; label: string; pixels: number; height: number; why?: string; failed: boolean; files?: string };
async function compare(id: string, before: Part, after: Part): Promise<Row> {
  const height = Math.max(before.image.height, after.image.height);
  const [a, b, difference] = [tall(before.image, height), tall(after.image, height), new PNG({ width: before.image.width, height })];
  const changed = pixelmatch(a.data, b.data, difference.data, a.width, height, { threshold: 0.06 });
  const row = { id, label: after.label, pixels: (100 * changed) / (a.width * height), height: after.image.height - before.image.height };
  const over = row.pixels > look.limit.pixels || Math.abs(row.height) > look.limit.height;
  const files = id.replace(/^\/ /, "home ").replace(/[^a-z0-9]+/gi, "-").replace(/^-/, "");
  if (changed) await Promise.all(Object.entries({ old: a, new: b, diff: difference }).map(([kind, image]) => writeFile(`${out}/${files}-${kind}.png`, PNG.sync.write(image))));
  const why = over ? accepted(id) : undefined;
  return { ...row, why, failed: over && !why, files: changed ? files : undefined };
}

const used = new Set<string>();
function accepted(id: string): string | undefined {
  const parts = id.split(" ");
  const found = Object.entries(look.accept ?? {}).find(([rule]) => rule.split(" ").every((one, n) => one === "*" || one === parts[n]));
  if (found) used.add(found[0]);
  return found?.[1];
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const jobs = paths.flatMap((path) => (look.widths ?? [390, 1440]).map((width) => ({ path, width })));
const rows = (await pool(jobs, 4, async ({ path, width }): Promise<Row[]> => {
  const [before, after] = await Promise.all([capture(browser, old, path, width), capture(browser, now, path, width)]);
  if (before.length !== after.length) return [{ id: `${path} ${width}`, label: `${before.length} sections before, ${after.length} now`, pixels: 100, height: 0, failed: true }];
  return Promise.all(before.map((part, n) => compare(`${path} ${width} ${n + 1}`, part, after[n]!)));
})).flat().sort((a, b) => Number(b.failed) - Number(a.failed) || b.pixels - a.pixels);
await browser.close();

const safe = (value: string) => value.replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
const failed = rows.filter((row) => row.failed);
const unused = Object.keys(look.accept ?? {}).filter((rule) => !used.has(rule));
await writeFile(`${out}/index.html`, `<!doctype html><html lang="en"><meta charset="utf-8"><title>${safe(new URL(site.origin).host)}: old and new</title>
<style>body{font:15px/1.5 system-ui;margin:24px;color:#14202b}details{border-top:1px solid #ccd;padding:8px 0}summary{cursor:pointer}.bad{color:#b3171a;font-weight:600}.why{color:#667}
.row{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:12px 0}figure{margin:0}img{width:100%;border:1px solid #ccd}</style>
<h1>${safe(new URL(site.origin).host)}</h1><p>Old: ${safe(old)}<br>New: ${safe(now)}<br>${rows.length} sections, ${failed.length} over the limit (${look.limit.pixels}% of pixels, ${look.limit.height} px of height). Most changed first; open one to see it.</p>
${rows.map((row) => `<details${row.failed ? " open" : ""}><summary><span class="${row.failed ? "bad" : ""}">${row.pixels.toFixed(1)}%</span> · ${row.height > 0 ? "+" : ""}${row.height} px · ${safe(row.id)} · ${safe(row.label)}${row.why ? ` <span class="why">accepted: ${safe(row.why)}</span>` : ""}</summary>
${row.files ? `<div class="row">${["old", "new", "diff"].map((kind) => `<figure><figcaption>${kind}</figcaption><img loading="lazy" src="${row.files}-${kind}.png" alt=""></figure>`).join("")}</div>` : ""}</details>`).join("\n")}</html>\n`);
for (const row of failed) console.log(`✗ ${row.id} (${row.label}): ${row.pixels.toFixed(1)}% of pixels, ${row.height} px of height`);
for (const rule of unused) console.log(`✗ accepted but no longer different: ${rule}`);
console.log(`${rows.length} sections, ${failed.length} over the limit, ${rows.filter((row) => row.why).length} accepted → ${out}/index.html`);
process.exitCode = failed.length || unused.length ? 1 : 0;
