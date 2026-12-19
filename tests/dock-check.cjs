#!/usr/bin/env node
// dock-check: does a site's dock move like Alaṅkāra's (the portfolio's, theyashsawarkar.dev, the reference)?
//
//   node tests/dock-check.cjs URL [URL...]      Chromium and Firefox
//   options: --browser NAME   one browser (chromium, firefox, webkit)
//            --wait MS        before measuring, for a page's entrance (default 3000)
//            --shots DIR      save Home's current and hover looks as PNGs
//
// On each URL it checks:
//   parts      the gliding lens (.glide-lens), hover intent (nav.dock.js-hot), the near-white capsule (.dock-pill)
//              with its dark copies of the tab row (.tabs.pill-ink) and of the logo (.home-ink)
//   logo       the logo in the dock is a circle
//   home look  Home's current look is its hover look: the same glass (computed styles and pixels), no white ring,
//              and never two glasses at once; the capsule is fully gone (opacity 0) when Home is current
//   travel     Home -> a tab, a tab -> another, a tab -> Home: the capsule moves through places in between from
//              where it was, never jumps while visible, and never appears at its goal without travelling
//   sections   (tabs are #links) scrolling moves the capsule through the tabs in between; a click glides the page
//              (slow in, slow out) and the capsule goes straight to the clicked tab; the hash is set after the glide;
//              Home's link (index.html#top or #top) never reloads the page
//   pages      (tabs are page links, a router that doesn't reload) the capsule sets off on the click
// Exit 1 if anything fails.
//
// Needs Playwright: one it can require (NODE_PATH), else it installs one into ~/.cache/dock-check (once).
const { execFileSync } = require("child_process"), fs = require("fs"), path = require("path"), os = require("os");

function playwright() {
  try { return require("playwright"); } catch (e) {}
  const dir = path.join(os.homedir(), ".cache", "dock-check"), mod = path.join(dir, "node_modules", "playwright");
  if (!fs.existsSync(mod)) {
    fs.mkdirSync(dir, { recursive: true });
    console.error("dock-check: installing Playwright into " + dir + " (once)");
    execFileSync("npm", ["install", "--silent", "--prefix", dir, "playwright"], { stdio: "inherit" });
    execFileSync(path.join(dir, "node_modules", ".bin", "playwright"), ["install", "chromium", "firefox"], { stdio: "inherit" });
  }
  return require(mod);
}

const args = process.argv.slice(2), urls = [];
let browsers = ["chromium", "firefox"], wait = 3000, shots = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--browser") browsers = [args[++i]];
  else if (args[i] === "--wait") wait = +args[++i];
  else if (args[i] === "--shots") shots = args[++i];
  else if (args[i] === "-h" || args[i] === "--help") { console.log(fs.readFileSync(__filename, "utf8").split("\n").slice(1, 23).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); process.exit(0); }
  else urls.push(args[i]);
}
if (!urls.length) { console.error("usage: dock-check URL [URL...] (see --help)"); process.exit(2); }

const TABS = "nav.dock .tabs:not(.pill-ink) a";
const HOME = "nav.dock .ak-home:not(.home-ink)";

// ── helpers that run in the page ──
const center = (pg, sel) => pg.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const away = async (pg) => { await pg.mouse.move(5, 5, { steps: 3 }); };
async function hoverOn(pg, sel) { const c = await center(pg, sel); await pg.mouse.move(c.x - 6, c.y, { steps: 4 }); await pg.mouse.move(c.x, c.y, { steps: 4 }); }
async function record(pg) {
  await pg.evaluate(() => { window.__rec = []; window.__on = true; const nav = document.querySelector("nav.dock");
    const tick = () => { const p = nav.querySelector(".dock-pill"), n = nav.getBoundingClientRect();
      if (p) { const r = p.getBoundingClientRect(); window.__rec.push({ x: r.left - n.left, w: r.width, o: +getComputedStyle(p).opacity, y: scrollY, t: performance.now() }); }
      if (window.__on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
}
const stop = (pg) => pg.evaluate(() => { window.__on = false; return window.__rec; });
const relX = (pg, sel) => pg.$eval(sel, (e) => { const n = e.closest("nav.dock").getBoundingClientRect(), r = e.getBoundingClientRect(); return r.left - n.left; });

// A recording of the capsule going from `from` (an x, or null when it starts on Home invisible) to `to`.
travel.stalls = [];
function travel(rec, fromX, toX, { fadeIn = false, fadeOut = false } = {}) {
  const bad = [], vis = rec.filter((r) => r.o > 0.3), span = Math.abs(toX - fromX);
  if (!rec.length) return ["no frames recorded"];
  // a jump: a big step in a normal frame. A big step after a stalled frame (the browser busy, e.g. swapping the page)
  // is the spring catching up on the time it missed, and is reported as a stall instead
  for (let i = 1; i < rec.length; i++) if (rec[i].o > 0.3 && rec[i - 1].o > 0.3 && Math.abs(rec[i].x - rec[i - 1].x) > Math.max(80, span * 0.35)) {
    const gap = rec[i].t - rec[i - 1].t;
    if (gap > 50) travel.stalls.push(`${Math.round(rec[i].x - rec[i - 1].x)} px after a ${Math.round(gap)} ms frame`);
    else bad.push(`jumped ${Math.round(rec[i].x - rec[i - 1].x)} px in one ${Math.round(gap)} ms frame while visible`);
  }
  if (fadeIn) {   // leaving Home: it must first be seen near Home, not at the goal
    const first = vis[0];
    if (!first) bad.push("never became visible");
    else if (Math.abs(first.x - toX) < span * 0.6) bad.push(`appeared ${Math.round(Math.abs(first.x - toX))} px from its goal (of ${Math.round(span)}): it popped up instead of travelling from Home`);
  }
  const places = new Set(rec.filter((r) => r.o > 0.05).map((r) => Math.round(r.x))).size;
  if (places < 6) bad.push(`only ${places} places on the way (it jumps)`);
  const end = rec[rec.length - 1];
  if (Math.abs(end.x - toX) > 2) bad.push(`ended ${Math.round(end.x - toX)} px off its goal`);
  if (fadeOut && end.o !== 0) bad.push(`still showing on Home (opacity ${end.o})`);
  if (!fadeOut && end.o < 0.99) bad.push(`not fully shown at its goal (opacity ${end.o})`);
  if (fadeOut) { const near = rec.filter((r) => r.o > 0.05 && Math.abs(r.x - fromX) > 4).length; if (near < 3) bad.push("faded where it was instead of travelling home"); }
  return bad;
}

async function parts(pg) {
  return pg.evaluate(() => { const nav = document.querySelector("nav.dock"); if (!nav) return { nav: false };
    const pill = nav.querySelector(".dock-pill"), img = nav.querySelector(".ak-home:not(.home-ink) img, .ak-home:not(.home-ink) svg");
    return { nav: true, lens: !!nav.querySelector(".glide-lens"), hot: nav.classList.contains("js-hot"), pill: !!pill,
      ink: !!(pill && pill.querySelector(".tabs.pill-ink")), homeInk: !!(pill && pill.querySelector(".home-ink")), home: !!nav.querySelector(".ak-home:not(.home-ink)"),
      round: img ? getComputedStyle(img).borderRadius : null, w: img ? img.getBoundingClientRect().width : 0 }; });
}

// Compare two PNG screenshots in the page: the share of pixels that differ noticeably, and the mean difference.
async function pixelDiff(pg, a, b) {
  return pg.evaluate(async ([a, b]) => {
    const load = (s) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + s; });
    const [ia, ib] = await Promise.all([load(a), load(b)]), w = ia.width, h = ia.height;
    const px = (i) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.drawImage(i, 0, 0); return x.getImageData(0, 0, w, h).data; };
    const da = px(ia), db = px(ib); let n = 0, sum = 0;
    for (let i = 0; i < da.length; i += 4) { const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); sum += d; if (d > 24) n++; }
    return { share: n / (w * h), mean: sum / (w * h) };
  }, [a.toString("base64"), b.toString("base64")]);
}

const GLASS = ["backgroundImage", "borderTopColor", "borderTopWidth", "boxShadow", "borderTopLeftRadius"];
async function homeLook(pg, kind, out) {
  // Home is current here and the pointer is away: its glass shows (::before), the capsule is gone
  await away(pg); await pg.waitForTimeout(2200);
  const rest = await pg.evaluate((G) => { const h = document.querySelector("nav.dock .ak-home:not(.home-ink)"), s = getComputedStyle(h, "::before"), p = document.querySelector("nav.dock .dock-pill");
    return { on: h.classList.contains("on"), opacity: +s.opacity, pill: p ? +getComputedStyle(p).opacity : null, style: Object.fromEntries(G.map((k) => [k, s[k]])) }; }, GLASS);
  if (!rest.on) return ["Home isn't current at the top"];
  const clip = await pg.$eval(HOME, (e) => { const r = e.getBoundingClientRect(); return { x: Math.floor(r.x) - 2, y: Math.floor(r.y) - 2, width: Math.ceil(r.width) + 4, height: Math.ceil(r.height) + 4 }; });
  const a = await pg.screenshot({ clip });
  await hoverOn(pg, HOME); await pg.waitForTimeout(2200);
  const hov = await pg.evaluate((G) => { const h = document.querySelector("nav.dock .ak-home:not(.home-ink)"), l = document.querySelector("nav.dock .glide-lens"), s = getComputedStyle(l), b = getComputedStyle(h, "::before");
    const hr = h.getBoundingClientRect(), lr = l.getBoundingClientRect();
    return { before: +b.opacity, lens: +s.opacity, fit: Math.max(Math.abs(hr.left - lr.left), Math.abs(hr.top - lr.top), Math.abs(hr.width - lr.width), Math.abs(hr.height - lr.height)), style: Object.fromEntries(G.map((k) => [k, s[k]])) }; }, GLASS);
  const b = await pg.screenshot({ clip });
  if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, `${kind}-home-current.png`), a); fs.writeFileSync(path.join(out, `${kind}-home-hover.png`), b); }
  const bad = [];
  if (rest.opacity < 0.99) bad.push(`Home's current glass isn't showing (opacity ${rest.opacity})`);
  if (rest.pill !== null && rest.pill !== 0) bad.push(`the capsule is still faintly on Home (opacity ${rest.pill})`);
  if (hov.lens < 0.99) bad.push("the lens isn't on Home under the pointer");
  if (hov.before > 0.01) bad.push(`two glasses on Home under the pointer (its own at ${hov.before})`);
  if (hov.fit > 1) bad.push(`the lens doesn't fit Home (${hov.fit.toFixed(1)} px off)`);
  for (const k of GLASS) if (rest.style[k] !== hov.style[k]) bad.push(`current and hover differ in ${k}: ${rest.style[k]} vs ${hov.style[k]}`);
  const d = await pixelDiff(pg, a, b);
  if (d.share > 0.02 || d.mean > 3) bad.push(`current and hover look differ in pixels (${(d.share * 100).toFixed(1)}% differ, mean ${d.mean.toFixed(1)})`);
  await away(pg);
  return bad.length ? bad : [`same glass (pixels: ${(d.share * 100).toFixed(2)}% differ, mean ${d.mean.toFixed(2)})`];
}

async function sections(pg, kind) {
  const out = [], ok = (m) => out.push(`ok   ${kind}: ${m}`), fail = (m) => out.push(`FAIL ${kind}: ${m}`);
  const ids = await pg.$$eval(TABS, (as) => as.map((a, i) => ({ i, h: a.getAttribute("href") })).filter((t) => t.h.startsWith("#") && t.h.length > 1 && document.querySelector(t.h)));
  if (ids.length < 2) return null;
  const tabSel = (i) => `${TABS}:nth-of-type(${i + 1})`;
  const first = ids[0], lastT = ids[ids.length - 1];
  // Home -> the last tab, by a click: the capsule fades in on the way from Home, the page glides, the spy waits
  await pg.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await away(pg); await pg.waitForTimeout(2200);
  await pg.evaluate(() => { window.__marker = 1; });
  const homeX = await relX(pg, HOME);
  await record(pg);
  const c = await center(pg, tabSel(lastT.i)); await pg.mouse.click(c.x, c.y); await away(pg); await pg.waitForTimeout(3200);
  let rec = await stop(pg); const toX = await relX(pg, tabSel(lastT.i));
  let bad = travel(rec, homeX, toX, { fadeIn: true });
  bad.length ? fail("Home -> " + lastT.h + ": " + bad.join("; ")) : ok(`Home -> ${lastT.h}: travels from Home (${new Set(rec.map((r) => Math.round(r.x))).size} places)`);
  // the click glided the page (slow in: small first steps), set the hash after, and the spy didn't stop on the way
  const ys = rec.map((r) => r.y), moves = ys.slice(1).map((y, i) => Math.abs(y - ys[i])).filter((d) => d > 0), total = Math.abs(ys[ys.length - 1] - ys[0]);
  const smooth = moves.length >= 30 && (moves[0] || 0) < Math.max(8, total * 0.01);
  smooth ? ok(`a click glides the page (${moves.length} steps)`) : fail(`a click jumps or lurches (${moves.length} steps, the first ${Math.round(moves[0] || 0)} px of ${Math.round(total)})`);
  const xs = rec.filter((r) => r.o > 0.3).map((r) => r.x), backwards = xs.some((x, i) => i && (x - xs[i - 1]) * Math.sign(toX - homeX) < -2);
  backwards ? fail("on the way the capsule turned back (the scroll spy stopped it at a section in between)") : ok("the capsule goes straight to the clicked tab");
  const hash = await pg.evaluate(() => location.hash);
  hash === lastT.h ? ok(`the hash is ${hash} after the glide`) : fail(`the hash is "${hash}" after the glide, not ${lastT.h}`);
  // a tab -> another, by scrolling: places in between
  await record(pg);
  await pg.evaluate((id) => document.querySelector(id).scrollIntoView(), first.h); await pg.waitForTimeout(2600);
  rec = await stop(pg);
  bad = travel(rec, toX, await relX(pg, tabSel(first.i)));
  bad.length ? fail("scrolling " + lastT.h + " -> " + first.h + ": " + bad.join("; ")) : ok(`scrolling travels (${new Set(rec.map((r) => Math.round(r.x))).size} places)`);
  // a tab -> Home, by clicking the logo (index.html#top or #top: the same page, never a reload)
  const fromX = await relX(pg, tabSel(first.i));
  await record(pg);
  const h = await center(pg, HOME); await pg.mouse.click(h.x, h.y); await away(pg); await pg.waitForTimeout(3200);
  rec = await stop(pg);
  bad = travel(rec, fromX, await relX(pg, HOME), { fadeOut: true });
  bad.length ? fail("tab -> Home: " + bad.join("; ")) : ok("tab -> Home: travels home and fades");
  const after = await pg.evaluate(() => ({ marker: window.__marker, y: scrollY, hash: location.hash, href: document.querySelector("nav.dock .ak-home:not(.home-ink)").getAttribute("href") }));
  if (after.marker !== 1) fail(`the logo's link (${after.href}) reloaded the page`);
  else if (after.y > 1) fail(`the logo didn't take the page to the top (${after.y})`);
  else ok(`the logo (${after.href}) glides to the top without a reload`);
  return out;
}

async function pages(pg, kind) {
  const out = [], ok = (m) => out.push(`ok   ${kind}: ${m}`), fail = (m) => out.push(`FAIL ${kind}: ${m}`);
  // only this site's own pages (a GitHub tab leaves the site)
  const own = await pg.$$eval(TABS, (as) => as.map((a, i) => (new URL(a.href, location.href).origin === location.origin ? i + 1 : 0)).filter(Boolean));
  if (own.length < 2) return [`skip ${kind}: fewer than two tabs on this site`];
  await pg.evaluate(() => { window.__marker = 1; });
  // where the capsule starts: Home (invisible there, so it must fade in on the way) or the page's own tab
  const start = await pg.evaluate(() => { const on = document.querySelector("nav.dock .tabs:not(.pill-ink) a.on");
    return on ? [...document.querySelectorAll("nav.dock .tabs:not(.pill-ink) a")].indexOf(on) + 1 : 0; });
  const a = own.find((i) => i !== start && i !== own[own.length - 1]) || own[0], z = own[own.length - 1];
  const from = start ? `tab ${start}` : "Home";
  const steps = [[`${TABS}:nth-of-type(${a})`, `${from} -> tab ${a}`, start ? {} : { fadeIn: true }], [`${TABS}:nth-of-type(${z})`, `tab ${a} -> tab ${z}`, {}], [HOME, `tab ${z} -> Home`, { fadeOut: true }]];
  let fromX = await relX(pg, start ? `${TABS}:nth-of-type(${start})` : HOME);
  for (const [sel, name, opt] of steps) {
    await record(pg);
    const c = await center(pg, sel); await pg.mouse.click(c.x, c.y); await away(pg); await pg.waitForTimeout(3000);
    const marker = await pg.evaluate(() => window.__marker);
    if (marker !== 1) return [...out, `skip ${kind}: the tabs load new pages (no router), so the capsule can't travel between them; nothing to measure`];
    const rec = await stop(pg), toX = await relX(pg, sel);
    const bad = travel(rec, fromX, toX, opt);
    bad.length ? fail(`${name}: ${bad.join("; ")}`) : ok(`${name}: travels (${new Set(rec.map((r) => Math.round(r.x))).size} places)`);
    fromX = toX;
  }
  return out;
}

// Reduced motion: no lens, no capsule, the current tab drawn near-white by CSS, and a click still gets there.
// No script: the current place is still drawn (a near-white tab, or Home's glass).
async function fallbacks(browser, kind, url, mode) {
  const out = [];
  const drawn = (pg) => pg.evaluate(() => { const on = document.querySelector("nav.dock .tabs a.on"), h = document.querySelector("nav.dock .home.on, nav.dock .brand.on, nav.dock .ak-home.on");
    if (on) return { what: "tab", bg: getComputedStyle(on).backgroundColor };
    if (h) { const b = getComputedStyle(h, "::before"); return { what: "home", bg: b.content === "none" || b.content === "normal" ? 0 : b.opacity }; }
    return { what: "none" }; });
  const near = (d) => (d.what === "tab" ? /rgb\(24[0-9], 24[0-9], 24[0-9]\)/.test(d.bg) : d.what === "home" ? +d.bg > 0.99 : false);
  const rm = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } }), p1 = await rm.newPage();
  await p1.goto(url, { waitUntil: "load" }); await p1.waitForTimeout(1200);
  const own = await p1.$$eval(TABS, (as) => as.map((a, i) => (new URL(a.href, location.href).origin === location.origin ? i : -1)).filter((i) => i >= 0));
  if (own.length) { await (await p1.$$(TABS))[own[own.length - 1]].click(); await p1.waitForTimeout(mode === "pages" ? 1500 : 400); }
  const r = await p1.evaluate(() => ({ pill: !!document.querySelector("nav.dock .dock-pill"), lens: !!document.querySelector("nav.dock .glide-lens") }));
  const d1 = await drawn(p1);
  (!r.pill && !r.lens && near(d1)) ? out.push(`ok   ${kind}: reduced motion: nothing moves, the current ${d1.what} is still drawn`)
    : out.push(`FAIL ${kind}: reduced motion: ${r.pill ? "a capsule " : ""}${r.lens ? "a lens " : ""}${near(d1) ? "" : "the current place isn't drawn (" + JSON.stringify(d1) + ")"}`);
  await rm.close();
  const ns = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } }), p2 = await ns.newPage();
  await p2.goto(url, { waitUntil: "load" }); await p2.waitForTimeout(600);
  const d2 = await drawn(p2);
  near(d2) ? out.push(`ok   ${kind}: no script: the current ${d2.what} is still drawn`) : out.push(`FAIL ${kind}: no script: the current place isn't drawn (${JSON.stringify(d2)})`);
  await ns.close();
  return out;
}

async function run(pw, kind, url) {
  const b = await pw[kind].launch(), out = [];
  try {
    const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; pg.on("pageerror", (e) => errors.push(e.message));
    await pg.goto(url, { waitUntil: "load" }); await pg.waitForTimeout(wait);
    if (await pg.$$eval(TABS, (e) => e.length)) await hoverOn(pg, TABS);
    await pg.waitForTimeout(400);
    const p = await parts(pg);
    if (!p.nav) return [`FAIL ${kind}: no nav.dock`];
    const miss = [!p.lens && "the gliding lens", !p.hot && "hover intent (js-hot)", !p.pill && "the travelling capsule", p.pill && !p.ink && "the capsule's dark copy of the tabs",
      p.pill && p.home && !p.homeInk && "the logo inside the capsule (.home-ink)"].filter(Boolean);
    out.push(miss.length ? `FAIL ${kind}: missing ${miss.join(", ")}` : `ok   ${kind}: lens, hover intent, travelling capsule with the tabs and the logo inside`);
    if (p.home) out.push(p.round === "50%" ? `ok   ${kind}: the logo is a circle` : `FAIL ${kind}: the logo isn't round (border-radius ${p.round})`);
    const mode = (await pg.$$eval(TABS, (as) => as.filter((a) => (a.getAttribute("href") || "").startsWith("#")).length)) >= 2 ? "sections" : "pages";
    // Home's look, where Home is current (the top of a one-page site, or a page site's home page)
    if (p.home) {
      if (mode === "sections") { await pg.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); }
      const look = await pg.evaluate(() => document.querySelector("nav.dock .ak-home:not(.home-ink)").classList.contains("on"));
      if (look || mode === "sections") { const r = await homeLook(pg, kind, shots); out.push(...r.map((m) => (m.startsWith("same glass") ? `ok   ${kind}: Home's current look is its hover look, ${m}` : `FAIL ${kind}: ${m}`))); }
      else out.push(`skip ${kind}: Home isn't current on this page (open the home page to compare its looks)`);
    }
    out.push(...((mode === "sections" ? await sections(pg, kind) : await pages(pg, kind)) || []));
    if (errors.length) out.push(`FAIL ${kind}: page errors: ${errors.join(" | ")}`);
    out.push(...(await fallbacks(b, kind, url, mode)));
    if (travel.stalls.length) out.push(`note ${kind}: the browser stalled while the capsule moved (${travel.stalls.join("; ")}): the spring caught up, it didn't jump`);
    travel.stalls = [];
  } finally { await b.close(); }
  return out;
}

(async () => {
  const pw = playwright(); let fail = false;
  for (const url of urls) {
    console.log(url);
    for (const kind of browsers) {
      let lines; try { lines = await run(pw, kind, url); } catch (e) { lines = [`FAIL ${kind}: ${String(e.message || e).split("\n")[0]}`]; }
      for (const l of lines) { console.log("  " + l); if (l.startsWith("FAIL")) fail = true; }
    }
  }
  process.exit(fail ? 1 : 0);
})();
