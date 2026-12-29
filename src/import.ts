import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { parse, HTMLElement, NodeType, type Node } from "node-html-parser";
import { get, load, masker, pool, type Site } from "./lib.ts";

// Turns the live pages into Astro files: `leshrac import`, in the Astro project. It drops the page builder's
// wrappers and keeps each section's own HTML. Run it once per site: later edits are made in the Astro files,
// so it refuses to write over them without --force.
type Component = {
  selector: string;
  name: string;
  /** Prop → where to read it: "attribute", "selector@attribute" or "selector" (its text). */
  props?: Record<string, string>;
  /** The element holds a list: each item becomes an object in the page's frontmatter, so schema and page share it. */
  list?: { prop: string; item: string; fields: Record<string, string> };
};
type Import = {
  section: string;
  inner: string;
  keepClass: string;
  components: Component[];
  /** Text a customer may ask to change → the expression in src/site.ts that now holds it. Longest first. */
  facts: Record<string, string>;
  extraFiles?: string[];
};

const force = process.argv[3];
const site = await load<Site & { import: Import }>("site");
const mask = masker(site);
const rules = site.import;
const [pages, media] = await Promise.all([load<Record<string, any>>("baseline/pages"), load<{ path: string }[]>("baseline/media")]);
const uploads = new Set(media.map((file) => file.path));
const files = new Set(uploads);
const unknown = new Set<string>();

const local = (url: string) => {
  const path = url.replaceAll("&#038;", "&").replace(site.origin, "") || "/";
  if (path.startsWith("/wp-content/")) files.add(path.split("?")[0]!);
  return path;
};
/** The picture as it was uploaded, for one of the resized or converted copies WordPress and its cache serve. */
const original = (path: string) =>
  [path, path.replace(/(\.\w+)\.webp$/, "$1")].map((one) => one.replace(/-\d+x\d+(?=\.\w+$)/, "")).find((one) => uploads.has(one));
/** Pictures the pages use → the name of their file in src/images/. */
const pictures = new Map<string, string>();
function picture(path: string): { file: string; name: string } {
  let file = basename(path);
  if ([...pictures].some(([other, taken]) => taken === file && other !== path)) file = path.split("/").slice(-3).join("-");
  pictures.set(path, file);
  const words = file.replace(/\.\w+$/, "").split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const name = words.map((word, n) => (n ? word[0]!.toUpperCase() + word.slice(1) : word.toLowerCase())).join("");
  return { file, name: /^\d/.test(name) ? `picture${name}` : name };
}
const text = (value: string) => value.replace(/[{}]/g, (brace) => `{"${brace}"}`);
const facts = Object.entries(rules.facts).sort(([a], [b]) => b.length - a.length);
/** Text with each known fact as an expression. The facts are matched before braces are escaped, and a phone number is matched as dots: "••• •••-••••". */
function withFacts(value: string): string {
  for (const [fact, expression] of facts) {
    const at = value.indexOf(fact);
    if (at >= 0) return `${withFacts(value.slice(0, at))}{${expression}}${withFacts(value.slice(at + fact.length))}`;
  }
  return text(value);
}
/** The same as a JS expression, for a prop or a frontmatter value. */
function asExpression(value: string): string {
  for (const [fact, expression] of facts)
    if (value.includes(fact)) return "`" + value.replaceAll("`", "\\`").replaceAll("${", "\\${").replaceAll(fact, "${" + expression + "}") + "`";
  return JSON.stringify(value);
}

type Out = { imports: Set<string>; front: string[]; wa: boolean };
const block = /^(DIV|UL|OL|LI|P|H[1-6]|DETAILS|SUMMARY|FIGURE|SECTION)$/;

/** An uploaded picture as <Photo>, which resizes the original at build. The old copies keep their addresses in public/. */
function photo(all: Record<string, string>, out: Out): string | undefined {
  const old = decodeURI(local(all.src ?? ""));
  const path = original(old);
  if (!path || !/\.(jpe?g|png|webp)$/i.test(path)) return;
  for (const one of [all.src!, ...(all.srcset ?? "").split(",").map((copy) => copy.trim().split(/\s+/)[0]!)]) if (one) local(one);
  const { file, name } = picture(path);
  out.imports.add('import Photo from "@/components/Photo.astro";');
  out.imports.add(`import ${name} from "@/images/${file}";`);
  // WordPress writes "(max-width: 150px) 100vw, 150px" for a picture of one size.
  const fluid = all.sizes && !/^\(max-width: (\d+)px\) 100vw, \1px$/.test(all.sizes);
  const width = Number(all.width);
  const height = Number(all.height);
  const eager = all.loading === "eager";
  return "<Photo" + [
    `src={${name}}`,
    `alt="${(all.alt ?? "").replaceAll('"', "&quot;")}"`,
    all.class?.trim() && `class="${all.class}"`,
    !fluid && width && `width={${width}}`,
    // A square copy of a picture that is not square was cropped.
    !fluid && width === height && `height={${height}}`,
    fluid && `sizes="${all.sizes}"`,
    fluid && eager && "priority",
    !fluid && eager && 'loading="eager"',
  ].filter(Boolean).map((one) => ` ${one}`).join("") + " />";
}

function attributes(all: Record<string, string>, out: Out): string {
  return Object.entries(all).flatMap(([key, value]) => {
    if (key === "class" && !value.trim()) return [];
    if (key === "href" && value.includes("api.whatsapp.com")) {
      out.wa = true;
      return [`href={wa(${asExpression(new URL(value.replaceAll("&#038;", "&")).searchParams.get("text") ?? "")})}`];
    }
    if (key === "href" || key === "src") return [`${key}="${local(value)}"`];
    if (key === "srcset") return [`srcset="${value.split(",").map((one) => { const [url, size] = one.trim().split(/\s+/); return [local(url!), size].join(" ").trim(); }).join(", ")}"`];
    return [value === "" && key !== "alt" ? key : `${key}="${value.replaceAll('"', "&quot;")}"`];
  }).map((one) => ` ${one}`).join("");
}

function read(node: HTMLElement, from: string): string {
  const [selector, attribute] = from.includes("@") ? from.split("@") : [from, undefined];
  if (attribute === undefined && node.hasAttribute(from)) return node.getAttribute(from) ?? "";
  const found = selector ? node.querySelector(selector!) : node;
  return ((attribute ? found?.getAttribute(attribute) : found?.innerHTML) ?? "").replace(/\s+/g, " ").trim();
}

function print(node: Node, out: Out, depth: number): string {
  if (node.nodeType === NodeType.TEXT_NODE) return withFacts(node.rawText.replace(/\s+/g, " "));
  if (!(node instanceof HTMLElement)) return "";
  if (["SCRIPT", "STYLE", "LINK", "NOSCRIPT"].includes(node.tagName)) return "";
  const component = rules.components.find((c) => node.matches(c.selector));
  if (component) {
    out.imports.add(`import ${component.name} from "@/components/${component.name}.astro";`);
    const props = Object.entries(component.props ?? {}).flatMap(([prop, from]) => {
      const value = read(node, from);
      return value ? [` ${prop}=${/["{}]/.test(value) ? `{${JSON.stringify(value)}}` : `"${value}"`}`] : [];
    });
    if (component.list) {
      const { prop, item, fields } = component.list;
      const rows = node.querySelectorAll(item).map((row) =>
        `  { ${Object.entries(fields).map(([key, from]) => `${key}: ${asExpression(read(row, from))}`).join(", ")} },`);
      out.front.push(`const ${prop} = [\n${rows.join("\n")}\n];`);
      props.push(` ${prop}={${prop}}`);
    }
    return `<${component.name}${props.join("")} />`;
  }
  const tag = node.tagName.toLowerCase();
  const all: Record<string, string> = { ...node.attributes };
  if (tag === "img") {
    for (const key of ["src", "srcset", "sizes"]) if (all[`data-${key}`]) all[key] = all[`data-${key}`]!;
    for (const key of ["data-src", "data-srcset", "data-sizes", "data-lazyloaded"]) delete all[key];
    const resized = photo(all, out);
    if (resized) return resized;
  }
  const open = `<${tag}${attributes(all, out)}>`;
  if (node.isVoidElement) return open;
  const children = node.childNodes.filter((child) => child.nodeType !== NodeType.COMMENT_NODE);
  const blocks = children.some((child) => child instanceof HTMLElement && (block.test(child.tagName) || rules.components.some((c) => child.matches(c.selector))));
  const loose = children.every((child) => child instanceof HTMLElement || !child.rawText.trim());
  if (blocks && loose) {
    const pad = "\n" + "  ".repeat(depth + 1);
    const inside = children.map((child) => print(child, out, depth + 1).trim()).filter(Boolean);
    return `${open}${inside.map((one) => pad + one).join("")}\n${"  ".repeat(depth)}</${tag}>`;
  }
  return `${open}${children.map((child) => print(child, out, depth)).join("").replace(/^ | $/g, "")}</${tag}>`;
}

const head = (out: Out) => [...out.imports, ...(out.wa ? ['import { wa } from "@/lib/whatsapp";'] : [])];
const frontmatter = (body: string, out: Out, extra: string[]) => {
  const lines = [...extra, ...head(out)];
  if (/\bsite\./.test(body + out.front.join())) lines.push('import { site } from "@/site";');
  if (!lines.length && !out.front.length) return "";
  return `---\n${[lines.sort().join("\n"), ...out.front].filter(Boolean).join("\n\n")}\n---\n`;
};

type Section = { open: string; body: string; out: Out; name: string };
const read1 = async (path: string): Promise<[string, Section[]]> => {
  const root = parse(mask(await (await get(site.origin + path)).text()), { comment: false });
  return [path, root.querySelectorAll(rules.section).map((section) => {
    const out: Out = { imports: new Set(), front: [], wa: false };
    const kept = section.classNames.split(/\s+/).filter((one) => one.startsWith(rules.keepClass)).join(" ");
    const nodes = section.querySelectorAll(rules.inner).flatMap((inner) => inner.childNodes);
    const body = nodes.map((node) => print(node, out, 2).trim()).filter(Boolean).map((one) => `    ${one}`).join("\n");
    const last = nodes.findLast((node): node is HTMLElement => node instanceof HTMLElement && !["LINK", "SCRIPT", "STYLE"].includes(node.tagName));
    const component = last && rules.components.find((one) => last.matches(one.selector));
    const label = component?.name ?? (last?.classNames.split(/\s+/)[0] ?? "block").replace(rules.keepClass, "");
    const name = label.replace(/(^|[-_]+)(\w)/g, (_all, _dash, letter: string) => letter.toUpperCase());
    return { open: `<section class="${kept}"${section.id ? ` id="${section.id}"` : ""}>`, body, out, name };
  })];
};
const all = await pool(Object.keys(pages), 4, read1);

// A section that is the same on several pages is written once.
const key = (section: Section) => section.open + section.body + section.out.front.join();
const seen = new Map<string, number>();
for (const [, sections] of all) for (const section of sections) seen.set(key(section), (seen.get(key(section)) ?? 0) + 1);
const names = new Map<string, string>();
const written: [string, string][] = [];
const whole = (section: Section) => `  ${section.open}\n${section.body}\n  </section>`;
for (const [, sections] of all) for (const section of sections) {
  if (seen.get(key(section))! < 2 || names.has(key(section))) continue;
  let unique = section.name;
  for (let n = 2; [...names.values()].includes(unique); n++) unique = section.name + n;
  names.set(key(section), unique);
  const body = whole(section).replace(/^ {2}/gm, "");
  written.push([`src/sections/${unique}.astro`, `${frontmatter(body, section.out, [])}\n${body}\n`.trimStart()]);
}

for (const [path, sections] of all) {
  const page = pages[path];
  const out: Out = { imports: new Set(), front: [], wa: false };
  const body = sections.map((section) => {
    const shared = names.get(key(section));
    if (shared) { out.imports.add(`import ${shared} from "@/sections/${shared}.astro";`); return `  <${shared} />`; }
    for (const one of section.out.imports) out.imports.add(one);
    out.front.push(...section.out.front);
    out.wa ||= section.out.wa;
    return whole(section);
  }).join("\n\n");
  const crumbs = page.schema.map((one: string) => JSON.parse(one)).find((one: { "@type": string }) => one["@type"] === "BreadcrumbList");
  const last = crumbs?.itemListElement.at(-1).name;
  const lists = rules.components.flatMap((c) => c.list && out.front.some((one) => one.startsWith(`const ${c.list!.prop} `)) ? [` ${c.list.prop}={${c.list.prop}}`] : []);
  const props = `\n  title=${JSON.stringify(page.title)}\n  description=${JSON.stringify(page.description)}${last ? `\n  crumb=${JSON.stringify(last)}` : ""}${lists.map((one) => `\n ${one}`).join("")}\n`;
  const file = `src/pages${path === "/" ? "/index" : path.replace(/\/$/, "/index")}.astro`;
  written.push([file, `${frontmatter(body, out, ['import Page from "@/layouts/Page.astro";'])}\n<Page${props}>\n${body}\n</Page>\n`]);
}

for (const path of rules.extraFiles ?? []) local(path);
const exists = (path: string) => stat(path).then(() => true, () => false);
if (force !== "--force" && (await exists(`src/pages/index.astro`))) throw new Error(`This project already has pages: --force writes over them`);
await Promise.all(written.map(async ([file, body]) => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
}));

// WordPress gives each file a page of its own, which goes to the file.
const { attachments } = await load<{ attachments: { path: string; status: number; location: string | null }[] }>("baseline/urls");
const moved = attachments.filter((one) => one.status === 301 && one.location?.startsWith("/wp-content/")).map((one) => [one.path.replace(/\/$/, "").toLowerCase(), one.location]);
await mkdir(`src/data`, { recursive: true });
await writeFile(`src/data/attachments.json`, JSON.stringify(Object.fromEntries(moved), null, 2) + "\n");

let bytes = 0;
await pool([...files], 6, async (path) => {
  const file = `public${decodeURI(path)}`;
  if (await exists(file)) { bytes += (await stat(file)).size; return; }
  const response = await get(site.origin + encodeURI(decodeURI(path)));
  if (!response.ok) { unknown.add(`${path}: ${response.status}`); return; }
  const body = Buffer.from(await response.arrayBuffer());
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  bytes += body.length;
});
await mkdir(`src/images`, { recursive: true });
for (const [path, file] of pictures) if (!unknown.has(path)) await copyFile(`public${path}`, `src/images/${file}`);
for (const problem of unknown) console.log(`✗ ${problem}`);
console.log(`${all.length} pages, ${names.size} shared sections, ${files.size} files (${(bytes / 1e6).toFixed(1)} MB)`);
process.exitCode = unknown.size ? 1 : 0;
