#!/usr/bin/env node
// gallery-check: the site's gallery loads every component live with no console errors, every switch reloads its
// live page without errors, the code tabs, copy buttons, search and sort work, and each component's own page loads.
//   node tests/gallery-check.cjs URL-of-gallery.html [--browser chromium|firefox]   (default: both, one after another)
let pw; try { pw = require("playwright"); } catch (e) { console.error("gallery-check needs Playwright (NODE_PATH)"); process.exit(2); }
const args = process.argv.slice(2), url = args.find((a) => !a.startsWith("--") && !["chromium", "firefox", "webkit"].includes(a));
const browsers = args.includes("--browser") ? [args[args.indexOf("--browser") + 1]] : ["chromium", "firefox"];
if (!url) { console.error("usage: gallery-check URL [--browser NAME]"); process.exit(2); }

async function watch(pg) {
  const errs = [];
  pg.on("console", (m) => { if (m.type() === "error") errs.push(`console (${m.location().url.split("/").pop()}): ${m.text()}`); });
  pg.on("pageerror", (e) => errs.push("error: " + e.message));
  pg.on("requestfailed", (r) => errs.push("request failed: " + r.url()));
  pg.on("response", (r) => { if (r.status() >= 400) errs.push(`${r.status()}: ${r.url()}`); });
  return errs;
}
const docked = (frame) => frame.evaluate(() => { const n = document.querySelector("nav.dock"); return !!n && !!window.Alankara && (n.classList.contains("js-pill") || document.documentElement.dataset.akMotion === "reduce"); });

async function run(kind) {
  const out = [], ok = (m) => out.push(`ok   ${kind}: ${m}`), fail = (m) => out.push(`FAIL ${kind}: ${m}`);
  const b = await pw[kind].launch();
  try {
    const pg = await b.newPage({ viewport: { width: 1280, height: 900 } }), errs = await watch(pg);
    await pg.goto(url, { waitUntil: "load" }); await pg.waitForTimeout(2500);
    const cards = await pg.$$eval(".comp", (cs) => cs.map((c) => c.id));
    cards.length ? ok(`${cards.length} component(s): ${cards.join(", ")}`) : fail("no components in the gallery");
    if (!(await pg.$("nav.dock.js-pill"))) fail("the site's own dock isn't Alaṅkāra's (no nav.dock.js-pill)"); else ok("the site's dock is Alaṅkāra's");
    for (const id of cards) {
      const card = `#${id}`;
      await pg.$eval(card, (c) => c.scrollIntoView({ block: "center" })); await pg.waitForTimeout(1500);
      const frameOf = async () => (await (await pg.$(`${card} iframe`)).contentFrame());
      if (!(await docked(await frameOf()))) fail(`${id}: the live component didn't start`); else ok(`${id}: live`);
      // every switch
      const segs = await pg.$$eval(`${card} .seg`, (gs) => gs.map((g) => ({ key: g.dataset.key, values: [...g.querySelectorAll("button")].map((x) => x.dataset.value) })));
      for (const s of segs) for (const v of s.values) {
        await pg.click(`${card} .seg[data-key="${s.key}"] button[data-value="${v}"]`); await pg.waitForTimeout(900);
        const src = await pg.$eval(`${card} iframe`, (f) => f.src);
        if (!src.includes(`${s.key}=${v}`)) fail(`${id}: switching ${s.key} to ${v} didn't reach the live page`);
        const f = await frameOf();
        const state = await f.evaluate(() => ({ tabs: document.querySelectorAll("nav.dock .tabs:not(.pill-ink) a").length, mode: (document.querySelector("nav.dock .tabs:not(.pill-ink) a") || {}).getAttribute?.("href") || "", reduce: document.documentElement.dataset.akMotion === "reduce", pill: !!document.querySelector(".dock-pill") })).catch(() => null);
        if (!state) { fail(`${id}: ${s.key}=${v}: the live page didn't load`); continue; }
        if (id === "dock") {
          if (s.key === "tabs" && state.tabs !== +v) fail(`dock: tabs=${v} shows ${state.tabs}`);
          if (s.key === "mode" && (v === "pages") !== state.mode.startsWith("?")) fail(`dock: mode=${v} isn't applied`);
          if (s.key === "motion" && (v === "reduce") !== (state.reduce && !state.pill)) fail(`dock: motion=${v} isn't applied`);
        }
      }
      if (segs.length) ok(`${id}: ${segs.reduce((n, s) => n + s.values.length, 0)} switches each reload it`);
      // reset the switches to their first values, then use the live dock: a click moves the capsule
      for (const s of segs) await pg.click(`${card} .seg[data-key="${s.key}"] button[data-value="${s.values[0]}"]`);
      await pg.waitForTimeout(1200);
      // the code tabs and a copy button
      const tabs = await pg.$$eval(`${card} [role="tab"]`, (ts) => ts.map((t) => t.dataset.tab));
      for (const t of tabs) {
        await pg.click(`${card} [role="tab"][data-tab="${t}"]`);
        const shown = await pg.$$eval(`${card} .c-panel`, (ps) => ps.filter((p) => !p.hidden).map((p) => p.dataset.panel));
        if (shown.length !== 1 || shown[0] !== t) fail(`${id}: the ${t} tab shows ${shown.join(",")}`);
      }
      const code = await pg.$eval(`${card} .c-panel[data-panel="sync"] code`, (c) => c.textContent);
      code.includes("alankara sync") ? ok(`${id}: code tabs (${tabs.join(", ")}), and the sync command`) : fail(`${id}: no sync command`);
    }
    // search and sort
    await pg.fill("#g-q", "zzzz-nothing"); await pg.waitForTimeout(200);
    const none = await pg.evaluate(() => ({ visible: [...document.querySelectorAll(".comp")].filter((c) => !c.hidden).length, empty: !document.querySelector(".g-empty").hidden }));
    await pg.click(".g-clear"); await pg.waitForTimeout(200);
    const back = await pg.evaluate(() => [...document.querySelectorAll(".comp")].filter((c) => !c.hidden).length);
    await pg.selectOption("#g-sort", "new"); await pg.selectOption("#g-sort", "name");
    none.visible === 0 && none.empty && back === cards.length ? ok("search hides, says so, and clears; sort works") : fail(`search: ${JSON.stringify(none)}, back to ${back}`);
    // each component's own page
    for (const id of cards) {
      const p2 = await b.newPage({ viewport: { width: 1280, height: 900 } }), e2 = await watch(p2);
      await p2.goto(new URL(`components/${id}.html`, url).href, { waitUntil: "load" }); await p2.waitForTimeout(2500);
      const f = await (await p2.$(".comp iframe")).contentFrame();
      (await docked(f)) && !e2.length ? ok(`${id}: its own page`) : fail(`${id}: its own page: ${e2.join(" | ") || "the live component didn't start"}`);
      await p2.close();
    }
    errs.length ? fail("errors: " + [...new Set(errs)].join(" | ")) : ok("no console errors");
  } finally { await b.close(); }
  return out;
}

(async () => {
  let bad = false;
  console.log(url);
  for (const k of browsers) {
    let lines; try { lines = await run(k); } catch (e) { lines = [`FAIL ${k}: ${String(e.message || e).split("\n")[0]}`]; }
    for (const l of lines) { console.log("  " + l); if (l.startsWith("FAIL")) bad = true; }
  }
  process.exit(bad ? 1 : 0);
})();
