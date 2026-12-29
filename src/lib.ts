import { readFile } from "node:fs/promises";
import { parse } from "node-html-parser";

export type Site = {
  origin: string;
  /** Environment variables that hold a phone number to keep out of the saved files. */
  phones?: string[];
  /** Where a page's own content is, first match wins: the old site's selector, then the new one's. */
  content: string[];
  /** Content neither site is held to: a widget whose text changes by itself. */
  ignoreText?: string[];
  /** Structured data left out on purpose, by @type, with what points at it. */
  ignoreSchema?: string[];
  probeQuery: string;
  redirects: string[];
  legacy: string[];
  gtm?: string;
  behaviour?: {
    whatsapp: string;
    selector: string;
    fields: { brand: string; model: string; year: string };
    events: string[];
    refCookie: string;
  };
};

/** A site's settings and its saved copy live in its own repository, in this folder. */
export const folder = "leshrac";
export const load = async <T>(file: string): Promise<T> => JSON.parse(await readFile(`${folder}/${file}.json`, "utf8"));

/** Hides the digits of the site's phone numbers, however they are spaced. A different number stays as it is, so it still shows as a difference. */
export function masker({ phones = [] }: Site): (text: string) => string {
  const numbers = phones.flatMap((name) => {
    const digits = process.env[name];
    if (!digits || !/^\d{10,}$/.test(digits)) throw new Error(`${name} must be set to the phone number, digits only`);
    return [digits, digits.slice(-10)];
  });
  if (!numbers.length) return (text) => text;
  const pattern = new RegExp(numbers.map((digits) => [...digits].join("[ -]?")).join("|"), "g");
  return (text) => text.replace(pattern, (found) => found.replace(/\d/g, "•"));
}

const headers = { "user-agent": "Mozilla/5.0 (compatible; leshrac)" };

export async function get(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { redirect: "manual", headers, signal: AbortSignal.timeout(20_000), ...init });
      if (response.status < 500 || attempt === 2) return response;
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
  }
}

/** Runs `work` over `items`, a few at a time: shared hosting and its firewall stand behind this. */
export async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]!);
      }
    }),
  );
  return results;
}

const clean = (text: string) => text.replace(/[\s\u00a0]+/g, " ").trim();

/** Stable JSON: sorted keys, without the dates every edit changes. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (key, inner) => {
    if (key === "dateModified" || key === "datePublished") return undefined;
    if (!inner || typeof inner !== "object" || Array.isArray(inner)) return inner;
    return Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)));
  });
}

/** What a page owes a visitor, a crawler and an ad: compared field by field between two sites. */
export function readPage(html: string, { content, ignoreText = [], ignoreSchema = [] }: Site, origin: string) {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: true } });
  const meta = (name: string) =>
    root.querySelector(`meta[name="${name}"]`)?.getAttribute("content") ??
    root.querySelector(`meta[property="${name}"]`)?.getAttribute("content") ??
    null;
  const path = (href: string) => {
    const url = new URL(href, origin);
    return url.origin === origin ? url.pathname + url.search : null;
  };
  type Entity = Record<string, unknown>;
  const entities: Entity[] = root.querySelectorAll('script[type="application/ld+json"]').flatMap((script) => {
    const data = JSON.parse(script.rawText);
    return data["@graph"] ?? [data];
  });
  const ignored = new Set(entities.filter((one) => ignoreSchema.includes(String(one["@type"]))).map((one) => one["@id"]));
  const schema = entities
    .filter((one) => !ignored.has(one["@id"]))
    .map((one) => stable(Object.fromEntries(Object.entries(one).filter(([, value]) => !ignored.has((value as Entity | null)?.["@id"])))))
    .sort();
  const forms = root.querySelectorAll("form").map((form) =>
    form.querySelectorAll("input,textarea,select").flatMap((field) => {
      if (field.getAttribute("type") === "hidden") return [];
      const required = field.getAttribute("aria-required") === "true" || field.hasAttribute("required");
      return [{ label: (field.getAttribute("placeholder") ?? "").replace(/\s*\*$/, ""), required }];
    }),
  );
  const links = [...new Set(root.querySelectorAll("a[href]").flatMap((a) => path(a.getAttribute("href")!) ?? []))].sort();
  const tags = [...new Set(html.match(/\b(?:GTM-[A-Z0-9]{6,}|GT-[A-Z0-9]{6,}|G-[A-Z0-9]{8,}|AW-\d{8,}(?!\/))\b/g) ?? [])].sort();
  const main = content.map((selector) => root.querySelector(selector)).find(Boolean);
  main?.querySelectorAll(["script,style,noscript,form", ...ignoreText].join()).forEach((node) => node.remove());
  return {
    title: clean(root.querySelector("title")?.text ?? ""),
    description: meta("description"),
    canonical: root.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
    noindex: /noindex/.test(meta("robots") ?? ""),
    lang: root.querySelector("html")?.getAttribute("lang") ?? null,
    og: Object.fromEntries(["og:title", "og:description", "og:image", "og:type", "og:url"].map((name) => [name, meta(name)])),
    h1: root.querySelectorAll("h1").map((h) => clean(h.text)),
    headings: main?.querySelectorAll("h2,h3").map((h) => `${h.tagName} ${clean(h.text)}`) ?? [],
    text: main ? clean(main.structuredText) : null,
    schema,
    forms,
    links,
    tags,
  };
}

/** Where a path answers, without following it. */
export async function probe(origin: string, path: string, query = "") {
  const url = origin + path + (query ? (path.includes("?") ? "&" : "?") + query : "");
  const response = await get(url);
  await response.body?.cancel();
  const location = response.headers.get("location");
  return { path, status: response.status, location: location && new URL(location, url).href.replace(origin, "") };
}

export type Page = ReturnType<typeof readPage>;
export type Probe = Awaited<ReturnType<typeof probe>>;
