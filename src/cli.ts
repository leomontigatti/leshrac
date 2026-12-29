#!/usr/bin/env node
const commands = {
  capture: "save what the live WordPress site does today",
  import: "write its pages into this Astro project [--force]",
  verify: "hold an address to the saved copy: <origin> [--update]",
  look: "compare how the pages look: <new origin> [old origin]",
};
const command = process.argv[2] ?? "";
if (Object.hasOwn(commands, command)) await import(`./${command}.ts`);
else {
  console.log(`Run in the site's repository:\n${Object.entries(commands).map(([name, what]) => `  leshrac ${name.padEnd(8)} ${what}`).join("\n")}`);
  process.exitCode = 1;
}
