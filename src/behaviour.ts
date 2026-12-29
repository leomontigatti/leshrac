import { chromium, type Browser } from "playwright";
import { pool, type Site } from "./lib.ts";

type Click = { button: string; prevented: boolean; phone: string; host: string; text: string; event: unknown; beacon: unknown };
export type Behaviour = {
  session: unknown;
  sameRefOnReload: boolean;
  newRefPerVisit: boolean;
  catalogue: Record<string, string[]> | null;
  vehicleEvents: unknown[];
  clicks: Click[];
};

/** Drives one page as an ad visitor would. Nothing leaves the site: other hosts are blocked, and the beacon is recorded instead of sent. */
async function drive(browser: Browser, origin: string, path: string, want: NonNullable<Site["behaviour"]>): Promise<Behaviour> {
  const visit = async () => {
    const context = await browser.newContext({ viewport: { width: 414, height: 896 }, locale: "es-AR" });
    await context.route("**/*", (route) => {
      const request = route.request();
      return new URL(request.url()).origin === origin && request.method() === "GET" ? route.continue() : route.abort();
    });
    await context.addInitScript(() => {
      const log = { beacons: [] as unknown[], prevented: [] as boolean[] };
      Object.assign(window, { __log: log });
      navigator.sendBeacon = (_url, data) => {
        log.beacons.push(data instanceof FormData ? Object.fromEntries(data) : typeof data === "string" ? JSON.parse(data) : null);
        return true;
      };
      // The last listener of all: it notes whether the site stopped the click, then keeps the tab here.
      window.addEventListener("click", (event) => { log.prevented.push(event.defaultPrevented); event.preventDefault(); });
    });
    const page = await context.newPage();
    const url = `${origin}${path}?gclid=TEST_CLICK_ID`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction((name) => document.cookie.includes(`${name}=`), want.refCookie, { timeout: 15_000 });
    const ref = async () => (await context.cookies(url)).find((cookie) => cookie.name === want.refCookie)?.value ?? "";
    return { context, page, url, ref };
  };

  const [first, second] = await Promise.all([visit(), visit()]);
  const { page } = first;
  const ref = await first.ref();
  const result = await page.evaluate(({ want }) => {
    type Entry = Record<string, unknown>;
    const layer = () => ((window as unknown as { dataLayer: Entry[] }).dataLayer ?? []).filter((e) => want.events.includes(String(e["event"])));
    const strip = (e?: Entry) => e && Object.fromEntries(Object.entries(e).filter(([key]) => !key.startsWith("gtm.")));
    const log = (window as unknown as { __log: { beacons: unknown[]; prevented: boolean[] } }).__log;
    const session = strip(layer().find((e) => e["event"] === "session_init"));

    const box = document.querySelector(want.selector);
    let catalogue: Record<string, string[]> | null = null;
    if (box) {
      const [brand, model, year] = [want.fields.brand, want.fields.model, want.fields.year].map((s) => box.querySelector<HTMLSelectElement>(s)!);
      const set = (field: HTMLSelectElement, value: string) => { field.value = value; field.dispatchEvent(new Event("change", { bubbles: true })); };
      const start = brand!.value;
      catalogue = {};
      for (const option of [...brand!.options].filter((o) => o.value)) {
        set(brand!, option.value);
        catalogue[option.text] = [...model!.options].filter((o) => o.value).map((o) => o.text);
      }
      set(brand!, start || [...brand!.options].find((o) => o.value)!.value);
      set(model!, [...model!.options].find((o) => o.value)!.value);
      set(year!, [...year!.options].find((o) => o.value)!.value);
    }
    const vehicleEvents = layer().filter((e) => e["event"] === "vehicle_select").slice(-3).map(strip);

    const clicks = [...document.querySelectorAll<HTMLAnchorElement>(want.whatsapp)].map((link) => {
      const [beacons, stops] = [log.beacons.length, log.prevented.length];
      link.click();
      const url = new URL(link.href);
      return {
        button: link.dataset["origen"] ?? "enlace",
        prevented: log.prevented[stops] ?? true,
        host: url.host, phone: url.searchParams.get("phone") ?? "", text: url.searchParams.get("text") ?? "",
        event: strip(layer().filter((e) => e["event"] === "whatsapp_click").at(-1)),
        beacon: log.beacons[beacons] ?? null,
      };
    });
    return { session, catalogue, vehicleEvents, clicks };
  }, { want });

  await page.goto(first.url, { waitUntil: "domcontentloaded" });
  const outcome = { ...result, sameRefOnReload: (await first.ref()) === ref, newRefPerVisit: (await second.ref()) !== ref };
  await Promise.all([first.context.close(), second.context.close()]);
  // What differs on every visit takes a fixed name, so two runs compare equal.
  return JSON.parse(JSON.stringify(outcome).replaceAll(ref, "<REF>").replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/g, "<DATE>"));
}

export async function readBehaviour(origin: string, paths: string[], site: Site): Promise<Record<string, Behaviour>> {
  if (!site.behaviour) return {};
  const browser = await chromium.launch();
  try {
    const all = await pool(paths, 4, async (path) => [path, await drive(browser, origin, path, site.behaviour!)] as const);
    return Object.fromEntries(all);
  } finally {
    await browser.close();
  }
}
