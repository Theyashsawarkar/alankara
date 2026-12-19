// Alaṅkāra's remote MCP: a Cloudflare Worker speaking MCP over streamable HTTP (POST /mcp, JSON-RPC 2.0, JSON
// answers, stateless). It reads the published catalogue (components.json on the site), so it says exactly what the
// local `alankara mcp` says. The read tools are public; propose_component needs a bearer token and opens a pull
// request on GitHub for the user to review: it never publishes (ADR 0004).
//
// Secrets (wrangler secret put, never in the repo or wrangler.toml): PROPOSE_TOKEN (the bearer token agents send),
// GITHUB_TOKEN (fine-grained: contents and pull requests, read and write, on the one repo).
// Vars (wrangler.toml): CATALOGUE_URL, REPO, BASE_BRANCH.

const PROTOCOL = "2025-06-18";
const SITE_DEFAULT = "https://alankara.theyashsawarkar.dev";
const LIMITS = { bodyBytes: 200000, perHour: 5, gapMs: 60000 };

let cache = null;   // { at, cat }: the catalogue, kept five minutes per isolate
const recent = new Map();   // a token's digest -> its proposals' times (per isolate: a brake, not a ledger)

export async function catalogue(env, f) {
  if (cache && Date.now() - cache.at < 300000) return cache.cat;
  const r = await f(env.CATALOGUE_URL || SITE_DEFAULT + "/components.json", { cf: { cacheTtl: 300 } });
  if (!r.ok) throw new Error(`the catalogue answered ${r.status}`);
  cache = { at: Date.now(), cat: await r.json() };
  return cache.cat;
}
export function resetCache() { cache = null; recent.clear(); }

const text = (data, isError = false) => ({ content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 1) }], isError });

// ── the read tools: the same answers as alankara/mcp.py (catalogue.tool_list, tool_component, get_usage) ──
function toolList(cat) {
  return cat.components.map((e) => ({ name: e.name, title: e.title, purpose: e.purpose, versions: e.versions, latest: e.latest }));
}
async function toolComponent(cat, e, version, f) {
  const v = version ? (version.startsWith("v") ? version : "v" + version) : e.latest;
  if (!v) return text("nothing is released yet", true);
  if (!e.versions.includes(v)) return text(`no release ${v}; released: ${cat.versions.join(", ") || "none"}`, true);
  const site = cat.site || SITE_DEFAULT, files = {}, urls = {};
  for (const name of Object.keys(e.files)) {
    const url = `${site}/${v}/${name}`, r = await f(url);
    if (!r.ok) return text(`${url} answered ${r.status}`, true);
    files[name] = await r.text(); urls[name] = url;
  }
  return text({ name: e.name, version: v, released: true, files, file_urls: urls, contract: e.contract, usage: e.usage, api: e.api,
    theming: e.theming, accessibility: e.accessibility, reduced_motion: e.reduced_motion, no_script: e.no_script, pinned_copies: cat.pinned_copies });
}

// ── proposals: the same rules as alankara/proposals.py (catalogue.PROPOSAL_RULES, published in components.json) ──
const FIELDS = ["name", "title", "purpose", "description", "js", "css", "markup", "demo_html"];
const bytes = (s) => new TextEncoder().encode(s).length;
export function validate(args, cat) {
  const R = cat.mcp.proposal_rules, p = [], a = {};
  for (const k of FIELDS) { const v = args[k] ?? ""; if (typeof v !== "string") { p.push(`${k} must be text`); a[k] = ""; } else a[k] = v; }
  if (!new RegExp(R.name).test(a.name)) p.push("name must be a slug: a lower-case letter, then lower-case letters, digits or -, 2 to 31 long");
  else if (R.reserved.includes(a.name) || cat.components.some((e) => e.name === a.name)) p.push(`name '${a.name}' is taken`);
  for (const k of ["title", "purpose", "js", "css", "markup", "demo_html"]) if (!a[k].trim()) p.push(`${k} is empty`);
  for (const [k, cap] of Object.entries(R.caps)) {
    const size = k === "total" ? FIELDS.reduce((n, f) => n + bytes(a[f]), 0) : bytes(a[k] || "");
    if (size > cap) p.push(`${k} is ${size} bytes; the cap is ${cap}`);
  }
  for (const rule of R.forbidden) for (const f of rule.in) if (new RegExp(rule.pattern).test(a[f])) p.push(`${f} has ${rule.why}`);
  for (const rule of R.secrets) for (const f of FIELDS) if (new RegExp(rule.pattern).test(a[f])) p.push(`${f} has ${rule.why}`);
  const code = a.js + "\n" + a.css;
  if (new RegExp(R.motion.if).test(code) && !new RegExp(R.motion.needs).test(code)) p.push("it moves but ignores reduced motion: honour prefers-reduced-motion (CSS) or Alankara.still() (JS)");
  return p;
}

const q = (s) => JSON.stringify(s);   // a JSON string is a valid TOML basic string
export function draftFiles(a, when) {
  const n = a.name;
  return {
    [`components/${n}/${n}.js`]: a.js.trimEnd() + "\n",
    [`components/${n}/${n}.css`]: a.css.trimEnd() + "\n",
    [`components/${n}/demo.html`]: `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>${a.title} (draft) · Alaṅkāra</title>\n<link rel="stylesheet" href="${n}.css">\n<style>:root{color-scheme:dark}html{background:#000;color:#f4f4f2;font:400 15px/1.6 ui-sans-serif,system-ui,sans-serif}body{margin:0;padding:24px}</style>\n<script src="../core/core.js" defer></script>\n<script src="${n}.js" defer></script>\n</head>\n<body>\n${a.demo_html}\n</body>\n</html>\n`,
    [`components/${n}/component.toml`]: `# A proposal waiting for the user's approval (\`alankara approve ${n}\`). Until then it is in nothing that ships.\nstatus = "draft"\nproposed_by = ${q("an AI agent (remote MCP)")}\nproposed_at = ${q(when)}\nname = ${q(n)}\ntitle = ${q(a.title)}\npurpose = ${q(a.purpose)}\nsince = ""\nfiles = [${q(n + ".js")}, ${q(n + ".css")}, ${q(n + ".mjs")}]\nplay = "demo.html"\nmarkup = ${q(a.markup)}\ncontract = ${q(a.description || "")}\nusage = ""\napi = ""\naccessibility = ""\nreduced_motion = ""\nno_script = ""\n`,
  };
}

async function digest(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function sameSecret(given, want) {   // constant time: compare the digests
  if (!given || !want) return false;
  const [a, b] = await Promise.all([digest(given), digest(want)]);
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const b64 = (s) => { const u = new TextEncoder().encode(s); let bin = ""; for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(bin); };

async function openPullRequest(a, env, f, now) {
  const repo = env.REPO || "Theyashsawarkar/alankara", base = env.BASE_BRANCH || "main", api = `https://api.github.com/repos/${repo}`;
  const gh = async (method, path, body) => {
    const r = await f(api + path, { method, headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "User-Agent": "alankara-mcp", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = r.status === 204 ? {} : await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`GitHub ${method} ${path}: ${r.status} ${data.message || ""}`.trim());
    return data;
  };
  const when = new Date(now).toISOString(), branch = `proposal/${a.name}-${when.replace(/[-:]/g, "").slice(0, 15)}`;
  const ref = await gh("GET", `/git/ref/heads/${base}`);
  await gh("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha: ref.object.sha });
  for (const [path, content] of Object.entries(draftFiles(a, when)))
    await gh("PUT", `/contents/${path}`, { message: `Propose ${a.name}: ${path.split("/").pop()}`, content: b64(content), branch });
  const pr = await gh("POST", "/pulls", { title: `Proposal: ${a.title} (${a.name})`, head: branch, base, draft: true,
    body: `An AI agent proposed this component through Alaṅkāra's remote MCP. It is a **draft**: it is in nothing that ships until you review it, run \`alankara approve ${a.name}\` and release.\n\n**Purpose:** ${a.purpose}\n\nThe proposal passed the rules (slug name, size caps, no network fetches, no eval, rounded corners, reduced motion, no secrets). Check it in a browser before approving: \`node tests/smoke.cjs file://$PWD/components/${a.name}/demo.html\`.` });
  return { url: pr.html_url, number: pr.number, branch };
}

async function propose(args, env, f, auth, now) {
  if (!env.PROPOSE_TOKEN || !env.GITHUB_TOKEN) return text("Proposals are turned off on this server (it has no PROPOSE_TOKEN or GITHUB_TOKEN). The read tools work.", true);
  const given = (auth || "").replace(/^Bearer\s+/i, "");
  if (!(await sameSecret(given, env.PROPOSE_TOKEN))) return text("propose_component needs a valid bearer token (Authorization: Bearer <token>). The read tools need none.", true);
  const key = Array.from(await digest(given)).slice(0, 8).join("."), times = (recent.get(key) || []).filter((t) => now - t < 3600000);
  if (times.length >= LIMITS.perHour) return text(`Too many proposals: ${LIMITS.perHour} an hour. Try again later.`, true);
  if (times.length && now - times[times.length - 1] < LIMITS.gapMs) return text("One proposal a minute. Try again shortly.", true);
  const cat = await catalogue(env, f), problems = validate(args, cat);
  if (problems.length) return text({ accepted: false, problems, next: "Fix these and call propose_component again. Nothing was sent." }, true);
  times.push(now); recent.set(key, times);
  const pr = await openPullRequest(args, env, f, now);
  return text({ accepted: true, status: "draft", pull_request: pr.url, number: pr.number, branch: pr.branch,
    next: `It is a draft pull request: it's in nothing that ships. The user reviews it and approves with \`alankara approve ${args.name}\`; you can't approve it.` });
}

// ── JSON-RPC over HTTP ──
export async function rpc(msg, env, f, auth, now = Date.now()) {
  const { id, method, params = {} } = msg || {};
  if (id === undefined || id === null) return null;   // a notification: nothing to answer
  const ok = (result) => ({ jsonrpc: "2.0", id, result }), err = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
  try {
    if (method === "initialize") {
      const cat = await catalogue(env, f);
      return ok({ protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "alankara", version: cat.versions.at(-1) || "unreleased" },
        instructions: cat.mcp.instructions + " To add a component, call propose_component (it needs a bearer token): it opens a draft pull request the user reviews; it is never published by a tool." });
    }
    if (method === "ping") return ok({});
    if (method === "tools/list") { const cat = await catalogue(env, f); return ok({ tools: [...cat.mcp.tool_definitions, cat.mcp.propose_tool] }); }
    if (method === "tools/call") {
      const name = params.name, args = params.arguments || {};
      if (name === "propose_component") return ok(await propose(args, env, f, auth, now));
      const cat = await catalogue(env, f);
      if (name === "list_components") return ok(text(toolList(cat)));
      if (name === "get_component" || name === "get_usage") {
        const e = cat.components.find((x) => x.name === args.name);
        if (!e) return ok(text(`No component '${args.name}'. Components: ${cat.components.map((x) => x.name).join(", ")}`, true));
        return ok(name === "get_usage" ? text(e.get_usage) : await toolComponent(cat, e, args.version, f));
      }
      return err(-32602, `unknown tool '${name}'`);
    }
    return err(-32601, `unknown method '${method}'`);
  } catch (e) {
    return ok(text(`${e.name || "Error"}: ${e.message}`, true));
  }
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version" };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });

export async function handle(request, env = {}, f = fetch) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (url.pathname !== "/mcp") return new Response("Alaṅkāra's MCP server: POST JSON-RPC to /mcp. Catalogue: " + SITE_DEFAULT + "/components.json\n", { headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS } });
  if (request.method !== "POST") return new Response("POST JSON-RPC to /mcp (this server has no event stream)\n", { status: 405, headers: { Allow: "POST, OPTIONS", ...CORS } });
  const len = +(request.headers.get("content-length") || 0);
  if (len > LIMITS.bodyBytes) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `request too large (cap ${LIMITS.bodyBytes} bytes)` } }, 413);
  const raw = await request.text();
  if (bytes(raw) > LIMITS.bodyBytes) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `request too large (cap ${LIMITS.bodyBytes} bytes)` } }, 413);
  let msg; try { msg = JSON.parse(raw); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, 400); }
  const auth = request.headers.get("authorization");
  if (Array.isArray(msg)) {
    const out = (await Promise.all(msg.map((m) => rpc(m, env, f, auth)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await rpc(msg, env, f, auth);
  return out ? json(out) : new Response(null, { status: 202, headers: CORS });
}

export default { fetch: (request, env) => handle(request, env, fetch) };
