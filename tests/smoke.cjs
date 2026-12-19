#!/usr/bin/env node
// smoke: load a page headless, normally and with reduced motion, in Chromium: no console errors, no page errors,
// and something visible. Exit 0 ok, 1 failed, 3 Playwright isn't available (proposals report that, never install).
//   node tests/smoke.cjs URL [--browser chromium|firefox]
let pw; try { pw = require("playwright"); } catch (e) { console.log("Playwright isn't available"); process.exit(3); }
const args = process.argv.slice(2), url = args.find((a) => !a.startsWith("--")), kind = args.includes("--browser") ? args[args.indexOf("--browser") + 1] : "chromium";
(async () => {
  const b = await pw[kind].launch(); let fail = false;
  try {
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const ctx = await b.newContext({ reducedMotion, viewport: { width: 1200, height: 800 } }), pg = await ctx.newPage(), errs = [];
      pg.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text()); });
      pg.on("pageerror", (e) => errs.push("error: " + e.message));
      pg.on("requestfailed", (r) => errs.push("request failed: " + r.url()));
      await pg.goto(url, { waitUntil: "load" }); await pg.waitForTimeout(1200);
      await pg.mouse.move(300, 300, { steps: 5 }); await pg.mouse.move(600, 760, { steps: 8 }); await pg.waitForTimeout(400);
      const seen = await pg.evaluate(() => [...document.body.querySelectorAll("*")].some((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== "hidden"; }));
      if (!seen) errs.push("nothing visible on the page");
      console.log(`${errs.length ? "FAIL" : "ok  "} ${kind} ${reducedMotion === "reduce" ? "reduced motion" : "full motion"}${errs.length ? ": " + errs.join(" | ") : ""}`);
      if (errs.length) fail = true;
      await ctx.close();
    }
  } finally { await b.close(); }
  process.exit(fail ? 1 : 0);
})();
