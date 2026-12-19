// The remote MCP's handler (worker/src/index.js), with the site and GitHub's API mocked. It must answer the read tools
// exactly as the local `alankara mcp` does, apply the same proposal rules, keep proposals behind a token and a rate
// limit, and turn a good proposal into a draft pull request. Made-up data only.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { handle, validate, resetCache } from "../worker/src/index.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = "https://alankara.theyashsawarkar.dev";
// the site as the builder would publish it: components.json, llms.txt and each release's files
const site = JSON.parse(execFileSync("python3", ["-W", "ignore", "-c",
  "import sys,json; sys.path.insert(0, sys.argv[1]); from alankara import catalogue as C; print(json.dumps({k: v.decode() for k, v in C.site_files(sys.argv[1]).items()}))", ROOT], { maxBuffer: 1 << 26 }).toString());
const cat = JSON.parse(site["components.json"]);
const released = cat.versions.length > 0;

const GOOD = {
  name: "glow-chip", title: "Glow chip", purpose: "A small rounded chip that brightens under the pointer.", description: "`span.glow-chip` holds a short label.",
  js: "(function(G){const A=G.Alankara=G.Alankara||{};A.glowChip=function(el){if(A.still&&A.still())return;el.addEventListener('pointerenter',()=>el.classList.add('lit'));};})(globalThis);",
  css: ".glow-chip{display:inline-block;padding:6px 14px;border-radius:999px;transition:background-color .8s}@media (prefers-reduced-motion:reduce){.glow-chip{transition:none}}",
  markup: '<span class="glow-chip">Hello</span>', demo_html: '<span class="glow-chip">Hello</span>',
};

let calls;
function mockFetch(url, init = {}) {
  calls.push({ url, method: init.method || "GET", body: init.body, headers: init.headers || {} });
  if (url.startsWith(SITE + "/")) {
    const rel = url.slice(SITE.length + 1), body = site[rel];
    return Promise.resolve(body === undefined ? new Response("missing", { status: 404 }) : new Response(body, { status: 200 }));
  }
  if (url.startsWith("https://api.github.com/repos/Theyashsawarkar/alankara")) {
    const p = url.replace("https://api.github.com/repos/Theyashsawarkar/alankara", "");
    if (p === "/git/ref/heads/main") return Promise.resolve(Response.json({ object: { sha: "abc123" } }));
    if (p === "/git/refs") return Promise.resolve(Response.json({ ref: JSON.parse(init.body).ref }, { status: 201 }));
    if (p.startsWith("/contents/")) return Promise.resolve(Response.json({ content: {} }, { status: 201 }));
    if (p === "/pulls") return Promise.resolve(Response.json({ html_url: "https://github.com/Theyashsawarkar/alankara/pull/7", number: 7 }, { status: 201 }));
  }
  return Promise.resolve(new Response("unexpected " + url, { status: 500 }));
}
const ENV = { CATALOGUE_URL: SITE + "/components.json", REPO: "Theyashsawarkar/alankara", BASE_BRANCH: "main", PROPOSE_TOKEN: "made-up-propose-token", GITHUB_TOKEN: "made-up-github-token" };
async function rpc(body, { env = ENV, auth } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = auth;
  const r = await handle(new Request("https://example.workers.dev/mcp", { method: "POST", headers, body: JSON.stringify(body) }), env, mockFetch);
  return { status: r.status, json: r.status === 202 ? null : await r.json() };
}
const call = (name, args = {}, opts) => rpc({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, opts).then((r) => r.json.result);

// the local server's answers, for the same requests
function local(msgs) {
  const out = execFileSync(path.join(ROOT, "bin", "alankara"), ["mcp"], { input: msgs.map((m) => JSON.stringify(m)).join("\n") + "\n" }).toString();
  return out.trim().split("\n").map((l) => JSON.parse(l));
}

beforeEach(() => { calls = []; resetCache(); });

test("initialize and tools/list: the catalogue's own tool definitions, propose_component, and no approve", async () => {
  const init = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.match(init.json.result.instructions, /pinned copy/);
  const list = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const names = list.json.result.tools.map((t) => t.name);
  assert.deepEqual(names, ["list_components", "get_component", "get_usage", "propose_component"]);
  const loc = local([{ jsonrpc: "2.0", id: 2, method: "tools/list" }])[0].result.tools;
  assert.deepEqual(list.json.result.tools, loc.filter((t) => names.includes(t.name)), "the same definitions as the local server");
});

test("the read tools answer exactly as the local server does", async () => {
  const reqs = [["list_components", {}], ["get_usage", { name: "dock" }], ["get_component", { name: "nope" }]];
  if (released) reqs.push(["get_component", { name: "dock" }], ["get_component", { name: "dock", version: cat.versions.at(-1) }]);
  const loc = local(reqs.map(([name, args], i) => ({ jsonrpc: "2.0", id: i, method: "tools/call", params: { name, arguments: args } })));
  for (let i = 0; i < reqs.length; i++) {
    const remote = await call(...reqs[i]);
    assert.deepEqual(remote, loc[i].result, `${reqs[i][0]} ${JSON.stringify(reqs[i][1])}`);
  }
});

test("the proposal rules are the local ones", () => {
  const cases = [GOOD, { ...GOOD, name: "Bad Name" }, { ...GOOD, js: GOOD.js + "fetch('/x')" }, { ...GOOD, css: GOOD.css + ".x{border-radius:0}" },
    { ...GOOD, markup: "<span>someone@realmail.test.io</span>" }, { ...GOOD, js: "(function(){})()", css: ".a{transition:opacity 1s}" },
    { ...GOOD, demo_html: '<img src="https://example.com/a.png">' }, { ...GOOD, name: "dock" }, { ...GOOD, js: GOOD.js + "eval('1')" }];
  const py = JSON.parse(execFileSync("python3", ["-W", "ignore", "-c",
    "import sys,json; sys.path.insert(0, sys.argv[1]); from alankara import proposals as P; print(json.dumps([P.validate(c, private=False) for c in json.loads(sys.stdin.read())]))", ROOT],
    { input: JSON.stringify(cases) }).toString());
  cases.forEach((c, i) => assert.deepEqual(validate(c, cat), py[i], `case ${i}`));
  assert.deepEqual(py[0], []);
});

test("propose_component: no token, a wrong token, or a server without secrets is refused; the read tools stay public", async () => {
  let r = await call("propose_component", GOOD);
  assert.equal(r.isError, true); assert.match(r.content[0].text, /bearer token/);
  r = await call("propose_component", GOOD, { auth: "Bearer wrong" });
  assert.equal(r.isError, true);
  r = await call("propose_component", GOOD, { env: { CATALOGUE_URL: ENV.CATALOGUE_URL }, auth: "Bearer made-up-propose-token" });
  assert.match(r.content[0].text, /turned off/);
  assert.equal(calls.filter((c) => c.url.includes("api.github.com")).length, 0, "nothing reached GitHub");
  r = await call("list_components");
  assert.equal(r.isError, false);
});

test("propose_component: a bad proposal gets its problems and nothing reaches GitHub", async () => {
  const r = await call("propose_component", { ...GOOD, js: "eval('x')" }, { auth: "Bearer made-up-propose-token" });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /eval/);
  assert.equal(calls.filter((c) => c.url.includes("api.github.com")).length, 0);
});

test("propose_component: a good proposal becomes a draft pull request, then the rate limit holds", async () => {
  const r = await call("propose_component", GOOD, { auth: "Bearer made-up-propose-token" });
  assert.equal(r.isError, false, r.content[0].text);
  const res = JSON.parse(r.content[0].text);
  assert.equal(res.pull_request, "https://github.com/Theyashsawarkar/alankara/pull/7");
  assert.equal(res.status, "draft");
  const gh = calls.filter((c) => c.url.includes("api.github.com"));
  assert.deepEqual(gh.map((c) => c.method + " " + c.url.split("/alankara")[1]), [
    "GET /git/ref/heads/main", "POST /git/refs",
    "PUT /contents/components/glow-chip/glow-chip.js", "PUT /contents/components/glow-chip/glow-chip.css",
    "PUT /contents/components/glow-chip/demo.html", "PUT /contents/components/glow-chip/component.toml", "POST /pulls"]);
  assert.ok(gh.every((c) => c.headers.Authorization === "Bearer made-up-github-token"));
  const toml = Buffer.from(JSON.parse(gh[5].body).content, "base64").toString();
  assert.match(toml, /^status = "draft"$/m);
  const pr = JSON.parse(gh[6].body);
  assert.equal(pr.draft, true); assert.equal(pr.base, "main");
  assert.match(pr.head, /^proposal\/glow-chip-/);
  // a second one within the minute is refused
  const again = await call("propose_component", { ...GOOD, name: "glow-chip-two" }, { auth: "Bearer made-up-propose-token" });
  assert.equal(again.isError, true); assert.match(again.content[0].text, /a minute/);
});

test("HTTP: GET is 405, a notification is 202, too large is 413, bad JSON is 400", async () => {
  const get = await handle(new Request("https://example.workers.dev/mcp"), ENV, mockFetch);
  assert.equal(get.status, 405);
  assert.equal((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const big = await handle(new Request("https://example.workers.dev/mcp", { method: "POST", body: "x".repeat(210000) }), ENV, mockFetch);
  assert.equal(big.status, 413);
  const bad = await handle(new Request("https://example.workers.dev/mcp", { method: "POST", body: "{" }), ENV, mockFetch);
  assert.equal(bad.status, 400);
  const unknown = await rpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "approve", arguments: {} } });
  assert.equal(unknown.json.error.code, -32602);
});
