import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { open, phone, settings, type Mistake } from "./shop.ts";

const cli = join(import.meta.dirname, "../src/cli.ts");
const run = (cwd: string, ...args: string[]) =>
  new Promise<{ code: number; out: string }>((done) =>
    execFile(process.execPath, [cli, ...args], { cwd, env: { ...process.env, SHOP_PHONE: phone } }, (error, stdout, stderr) =>
      done({ code: error ? 1 : 0, out: stdout + stderr })));

let live: Awaited<ReturnType<typeof open>>;
let repo: string;
before(async () => {
  live = await open();
  repo = await mkdtemp(join(tmpdir(), "leshrac-"));
  await mkdir(join(repo, "leshrac"));
  await writeFile(join(repo, "leshrac/site.json"), JSON.stringify(settings(live.origin)));
  const { code, out } = await run(repo, "capture");
  assert.equal(code, 0, out);
});
after(async () => { live.close(); await rm(repo, { recursive: true }); });

async function against(mistake: Mistake | undefined, ...args: string[]) {
  const moved = await open(mistake);
  try { return await run(repo, args[0]!, moved.origin, ...args.slice(1)); } finally { moved.close(); }
}

test("the saved copy never holds the phone number", async () => {
  const saved = (await Promise.all(["pages", "behaviour"].map((file) => readFile(join(repo, `leshrac/baseline/${file}.json`), "utf8")))).join();
  assert.doesNotMatch(saved, /1100000000|11 0000-0000/);
  assert.match(saved, /•• ••••-••••/);
});

test("a faithful move passes", async () => {
  const { code, out } = await against(undefined, "verify");
  assert.equal(code, 0, out);
});

const caught: [Mistake, RegExp][] = [
  ["phone", /behaviour\.clicks/], ["title", /\/ title/], ["lost click id", /redirect \/viejo/],
  ["missing file", /file \/wp-content\/uploads\/a\.png/], ["REF made once", /newRefPerVisit/],
];
for (const [mistake, named] of caught)
  test(`verify catches: ${mistake}`, async () => {
    const { code, out } = await against(mistake, "verify");
    assert.equal(code, 1, out);
    assert.match(out, named);
  });

test("look passes the same page and catches a colour", async () => {
  const same = await against(undefined, "look");
  assert.equal(same.code, 0, same.out);
  const other = await against("colour", "look");
  assert.equal(other.code, 1, other.out);
  assert.match(other.out, /4 over the limit/);
});

test("--update accepts a changed page, never a broken address", async () => {
  const copy = await mkdtemp(join(tmpdir(), "leshrac-"));
  await cp(repo, copy, { recursive: true });
  const [renamed, broken] = await Promise.all([open("title"), open("lost click id")]);
  try {
    assert.equal((await run(copy, "verify", broken.origin, "--update")).code, 1);
    assert.equal((await run(copy, "verify", renamed.origin)).code, 1);
    const updated = await run(copy, "verify", renamed.origin, "--update");
    assert.equal(updated.code, 0, updated.out);
    const again = await run(copy, "verify", renamed.origin);
    assert.equal(again.code, 0, again.out);
  } finally { renamed.close(); broken.close(); await rm(copy, { recursive: true }); }
});
