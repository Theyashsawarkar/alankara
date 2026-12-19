"""The one description of every component: read from components/*/component.toml and the released tags. The MCP
server (local), docs/components.json and docs/llms.txt (the site, and through it the remote MCP) are all made from
here, so they can't disagree. Standard library only."""
import hashlib
import json
import os
import re
import subprocess
import tomllib

from . import VERSION

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://alankara.theyashsawarkar.dev"
REPO = "https://github.com/Theyashsawarkar/alankara"
MCP_URL = "https://alankara-mcp.theyashsawarkar.dev/mcp"   # the remote MCP (worker/), once the user deploys it
REMOTE_LIVE = False   # flip when worker/ is deployed, so llms.txt stops saying "not deployed yet"
NAME = "Alaṅkāra"
DEFAULT_DIR = "assets/alankara"
STAMP = "alankara.json"

PINNED_RULE = ("Every site keeps a pinned copy: `alankara sync` copies one released version's files into the site "
               f"(default `{DEFAULT_DIR}/`) with a stamp ({STAMP}: version and each file's sha256), and the site "
               "loads them from there. Never load them from the Alaṅkāra site or a CDN, and never edit the copy: "
               "change the library, release it, and sync again. `alankara sync <site> --check` (CI) fails when the "
               "copy isn't exactly a released version.")


# The MCP's instructions and tools: here, so the local server and the remote one (worker/, through components.json)
# say exactly the same
INSTRUCTIONS = ("Alaṅkāra is a framework-free UI/UX component library (plain JS and CSS, no dependencies). Call "
                "list_components to see what exists, get_component for a component's files, markup contract, API, "
                "theming and accessibility notes, and get_usage for how to add it to a site. Follow the markup "
                "contract exactly. Sites keep a pinned copy of a released version (`alankara sync`), never a link "
                "to a CDN, and never an edited copy.")

TOOLS = [
    {"name": "list_components",
     "description": "Every Alaṅkāra component: name, title, one-line purpose, released versions and the latest.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "get_component",
     "description": "One component in full: its JS, CSS and ES-module files (contents), the markup contract, a "
                    "minimal usage example, the API, theming custom properties, accessibility, reduced-motion and "
                    "no-script notes. version (e.g. v0.1.0) defaults to the newest release.",
     "inputSchema": {"type": "object", "required": ["name"],
                     "properties": {"name": {"type": "string"}, "version": {"type": "string"}}}},
    {"name": "get_usage",
     "description": "How to add a component to a site: the `alankara sync` command, the pinned-copy rule, the CI "
                    "check, the markup and how to start it.",
     "inputSchema": {"type": "object", "required": ["name"], "properties": {"name": {"type": "string"}}}},
]


PROPOSE_TOOL = {
    "name": "propose_component",
    "description": "Propose a new component. It is never published: it is checked (a slug name, size caps, no network "
                   "fetches, no eval, rounded corners, reduced-motion support, no secrets or private data) and kept as "
                   "a draft for the user to approve (locally: components/<name>/ with status draft, after a browser "
                   "smoke test; remotely: a pull request). js and css are the component's own code (it may use "
                   "globalThis.Alankara's core: glide, glideTo, frame, still); markup is the smallest complete HTML; "
                   "demo_html is a page body that shows it working.",
    "inputSchema": {"type": "object", "required": ["name", "title", "purpose", "js", "css", "markup", "demo_html"],
                    "properties": {"name": {"type": "string", "description": "a slug: lower-case letters, digits, -"},
                                   "title": {"type": "string"}, "purpose": {"type": "string", "description": "one line"},
                                   "description": {"type": "string", "description": "the markup contract, API, a11y notes"},
                                   "js": {"type": "string"}, "css": {"type": "string"},
                                   "markup": {"type": "string"}, "demo_html": {"type": "string"}}}}

LIST_PROPOSALS_TOOL = {
    "name": "list_proposals",
    "description": "Drafts waiting for the user's approval: name, title, when, and their last checks. (Only the user "
                   "approves, with `alankara approve <name>`; no tool can.)",
    "inputSchema": {"type": "object", "properties": {}}}

# What a proposal must pass, as data: the local server (Python re) and the Worker (JS RegExp) both read these, so
# the rules are the same in both places. Patterns use only syntax both engines share.
PROPOSAL_RULES = {
    "name": r"^[a-z][a-z0-9-]{1,30}$",
    "reserved": ["core", "dist", "docs", "demo", "tests", "worker", "alankara"],
    "caps": {"js": 60000, "css": 30000, "markup": 20000, "demo_html": 60000, "description": 4000, "title": 60,
             "purpose": 300, "total": 150000},
    "forbidden": [
        {"in": ["js", "demo_html"], "pattern": r"\bfetch\s*\(", "why": "a network fetch"},
        {"in": ["js", "demo_html"], "pattern": r"XMLHttpRequest|\bWebSocket\b|\bEventSource\b|sendBeacon", "why": "a network request"},
        {"in": ["js", "demo_html"], "pattern": r"\bimport\s*\(|\bimport\s[^;]*\bfrom\s*[\"']", "why": "an import (a component is one self-contained file)"},
        {"in": ["js", "demo_html"], "pattern": r"\beval\s*\(|new\s+Function\b|set(Timeout|Interval)\s*\(\s*[\"'`]", "why": "eval or code from a string"},
        {"in": ["js", "demo_html"], "pattern": r"document\.write", "why": "document.write"},
        {"in": ["css"], "pattern": r"@import", "why": "an @import (a network fetch)"},
        {"in": ["css", "markup", "demo_html"], "pattern": r"url\(\s*[\"']?(https?:)?//", "why": "an external url() (a network fetch)"},
        {"in": ["markup", "demo_html"], "pattern": r"(src|href|action|srcset)\s*=\s*[\"']?(https?:)?//", "why": "an external resource (a network fetch)"},
        {"in": ["markup", "demo_html"], "pattern": r"<iframe|<object|<embed|<html|<head|<body", "why": "a frame or a whole page (send the body's markup only)"},
        {"in": ["css", "demo_html"], "pattern": r"border(-[a-z-]+)?-radius\s*:\s*0(px)?\s*[;}!]", "why": "a square corner (every corner is rounded)"},
    ],
    "secrets": [
        {"pattern": r"AKIA[0-9A-Z]{16}", "why": "an AWS access key"},
        {"pattern": r"gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}", "why": "a GitHub token"},
        {"pattern": r"sk-[A-Za-z0-9_-]{20,}", "why": "an API key"},
        {"pattern": r"xox[baprs]-[A-Za-z0-9-]{10,}", "why": "a Slack token"},
        {"pattern": r"AIza[0-9A-Za-z_-]{35}", "why": "a Google API key"},
        {"pattern": r"-----BEGIN [A-Z ]*PRIVATE KEY-----", "why": "a private key"},
        {"pattern": r"[A-Za-z0-9._%+-]+@(?!example\.(com|org|net)\b)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}", "why": "an email address (use name@example.com)"},
        {"pattern": r"\+\d{1,3}[\s-]?\d{4,5}[\s-]?\d{5,6}\b|\b[6-9]\d{9}\b", "why": "a phone number (use made-up data)"},
    ],
    # moving code must honour reduced motion
    "motion": {"if": r"transition|animation|requestAnimationFrame|\.animate\(", "needs": r"prefers-reduced-motion|\.still\(|akMotion|ak-motion"},
}

def sha(data):
    return hashlib.sha256(data).hexdigest()


def _semver(tag):
    m = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    return tuple(map(int, m.groups())) if m else None


def _git(*args, root=ROOT):
    return subprocess.run(["git", "-C", root, *args], capture_output=True, check=False)


def tags(root=ROOT):
    """Released versions (vX.Y.Z tags), oldest first."""
    r = _git("tag", "-l", "v*", root=root)
    return sorted((t for t in r.stdout.decode().split() if _semver(t)), key=_semver)


def released(tag, rel, root=ROOT):
    """A file as it was in a release (None when it isn't there)."""
    r = _git("show", f"{tag}:{rel}", root=root)
    return r.stdout if r.returncode == 0 else None


def components(root=ROOT, drafts=False):
    """Every approved component's description (component.toml), by name. A draft (status = "draft", a proposal
    waiting for the user) is left out of everything (dist, releases, the catalogue, the site) unless drafts=True."""
    out = {}
    cdir = os.path.join(root, "components")
    for n in sorted(os.listdir(cdir)):
        p = os.path.join(cdir, n, "component.toml")
        if os.path.isfile(p):
            meta = tomllib.load(open(p, "rb"))
            if meta.get("status") == "draft" and not drafts:
                continue
            out[meta["name"]] = meta
    return out


# ============================================================ dist: what a site loads
def header(version, name):
    return (f"/*! {NAME} v{version} · {name} · MIT · {SITE}\n"
            f"    A pinned copy: change it in the library ({REPO}), release, then `alankara sync`. */\n")


def build_dist(root=ROOT, version=VERSION):
    """dist/<name>.js (core + the component, one file that works as a plain script and inside a module),
    dist/<name>.css, dist/<name>.mjs (the ES-module door)."""
    core = open(os.path.join(root, "components", "core", "core.js")).read()
    files = {}
    for name in components(root):
        d = os.path.join(root, "components", name)
        js = open(os.path.join(d, f"{name}.js")).read()
        files[f"dist/{name}.js"] = (header(version, name) + core.replace("__ALANKARA_VERSION__", version) + "\n" + js).encode()
        files[f"dist/{name}.css"] = (header(version, name) + open(os.path.join(d, f"{name}.css")).read()).encode()
        files[f"dist/{name}.mjs"] = (header(version, name) +
                                     f'import "./{name}.js";\n'
                                     "const A = globalThis.Alankara;\n"
                                     f"export const {name} = A.{name}, glide = A.glide, glideTo = A.glideTo, "
                                     "stopGlide = A.stopGlide, frame = A.frame, version = A.version;\n"
                                     "export default A;\n").encode()
    return files


# ============================================================ releases and pinned copies
def release_files(tag, root=ROOT):
    """Every dist file of a release: {file name: bytes}."""
    r = _git("ls-tree", "--name-only", f"{tag}:dist", root=root)
    if r.returncode:
        return {}
    return {n: released(tag, f"dist/{n}", root) for n in r.stdout.decode().split()}


def manifest(version, files):
    """The stamp a pinned copy carries, and the one each release publishes (v<x>/alankara.json on the site)."""
    return {"library": "alankara", "version": version, "source": REPO, "site": SITE,
            "files": {n: sha(files[n]) for n in sorted(files)}}


def current(name, version=None, root=ROOT):
    """(version, {file: bytes}, released?) for a component: a release (the newest by default), else this checkout's
    dist when nothing is released yet."""
    meta = components(root)[name]
    ts = tags(root)
    if version:
        v = version if version.startswith("v") else "v" + version
        if v not in ts:
            raise KeyError(f"no release {v}; released: {', '.join(ts) or 'none'}")
        rel = release_files(v, root)
        return v, {f: rel[f] for f in meta["files"] if f in rel}, True
    for v in reversed(ts):
        rel = release_files(v, root)
        if all(f in rel for f in meta["files"]):
            return v, {f: rel[f] for f in meta["files"]}, True
    dist = build_dist(root)
    return "v" + VERSION, {f: dist["dist/" + f] for f in meta["files"]}, False


def versions_of(name, root=ROOT):
    meta = components(root)[name]
    return [v for v in tags(root) if all(f in release_files(v, root) for f in meta["files"])]


# ============================================================ what agents read (MCP, components.json, llms.txt)
def entry(meta, versions):
    """One component as components.json describes it (everything but the files' contents)."""
    latest = versions[-1] if versions else None
    return {
        "name": meta["name"], "title": meta["title"], "purpose": meta["purpose"], "since": meta["since"],
        "versions": versions, "latest": latest,
        "files": {f: f"{SITE}/{latest}/{f}" for f in meta["files"]} if latest else {},
        "contract": meta["contract"].strip(), "usage": meta["usage"].strip(), "api": meta["api"].strip(),
        "theming": meta.get("theming", {}), "accessibility": meta["accessibility"].strip(),
        "reduced_motion": meta["reduced_motion"].strip(), "no_script": meta["no_script"].strip(),
    }


def usage_text(e):
    """get_usage: how to add a component to a site (the same words locally and remotely)."""
    files = ", ".join(e["files"]) or "(no release yet)"
    return f"""# Adding the {e['title']} ({NAME} {e['latest'] or 'unreleased'}) to a site

1. Copy a released version into the site (pinned copy):

       alankara sync <site-dir> --to {DEFAULT_DIR}            # the newest release
       alankara sync <site-dir> --to {DEFAULT_DIR} --version {e['latest'] or 'vX.Y.Z'}

   Without the command: download {files} from {SITE}/{e['latest'] or 'vX.Y.Z'}/ and the stamp
   {SITE}/{e['latest'] or 'vX.Y.Z'}/{STAMP} into the same folder.

2. {PINNED_RULE}

3. In CI: `alankara sync <site-dir> --to {DEFAULT_DIR} --check` (exit 1 when the copy differs from every release).

4. Markup:

{e['contract']}

5. Load and start it:

{e['usage']}

6. API:

{e['api']}
"""


def catalogue(root=ROOT):
    comps = components(root)
    return {
        "library": "alankara", "name": NAME, "site": SITE, "repo": REPO,
        "description": "Framework-free UI/UX components (plain JS and CSS, no dependencies) for the Spatial look.",
        "versions": tags(root), "pinned_copies": PINNED_RULE,
        "mcp": {"local": "alankara mcp (stdio)", "remote": MCP_URL, "tools": ["list_components", "get_component", "get_usage"],
                "instructions": INSTRUCTIONS, "tool_definitions": TOOLS,
                "propose_tool": PROPOSE_TOOL, "proposal_rules": PROPOSAL_RULES},
        "components": [dict(entry(m, versions_of(n, root)), get_usage=None) for n, m in comps.items()],
    }


def _fill_usage(cat):
    for e in cat["components"]:
        e["get_usage"] = usage_text(e)
    return cat


def components_json(root=ROOT):
    return _fill_usage(catalogue(root))


def llms_txt(cat):
    lines = [f"# {NAME} (alankara)", "",
             f"> {cat['description']} Each component is one JS file, one CSS file and an ES-module door, copied into "
             "a site as a pinned copy.", "",
             "How an agent should use it:", "",
             "- Read the catalogue first: every component, its versions, the markup contract, usage, API, theming, "
             "accessibility and reduced-motion notes, and the file URLs of each release.",
             "- Use the markup contract exactly; don't invent classes the script makes itself.",
             f"- {cat['pinned_copies']}", "",
             "## Catalogue", "",
             f"- [components.json]({SITE}/components.json): everything, machine-readable", "",
             "## MCP", "",
             f"- Remote (streamable HTTP): {cat['mcp']['remote']}" + ("" if REMOTE_LIVE else " (not deployed yet)"),
             "- Local (stdio): `alankara mcp` from a checkout of the repo",
             "- Tools: list_components, get_component(name, version?), get_usage(name); propose_component(...) to "
             "propose a new one (a draft the user approves; remotely it needs a bearer token), list_proposals (local)", "",
             f"- [Gallery]({SITE}/gallery.html): every component live", "",
             "## Components", ""]
    for e in cat["components"]:
        lines.append(f"- [{e['title']}]({SITE}/components/{e['name']}.html): {e['purpose']} Latest {e['latest'] or 'unreleased'}; "
                     + ", ".join(f"[{f}]({u})" for f, u in e["files"].items()))
    lines += ["", "## Optional", "", f"- [Source]({REPO})", f"- [Releases]({REPO}/tags)", ""]
    return "\n".join(lines)


def site_files(root=ROOT):
    """The site's extra files (scripts/build-site.py calls this, see site.toml `generate`): the catalogue, llms.txt,
    each release's files with its stamp, and the demo pages' copy of the newest dist."""
    cat = components_json(root)
    out = {"components.json": (json.dumps(cat, indent=1, ensure_ascii=False) + "\n").encode(),
           "llms.txt": llms_txt(cat).encode()}
    for v in tags(root):
        rel = release_files(v, root)
        for f, data in rel.items():
            out[f"{v}/{f}"] = data
        if rel:
            out[f"{v}/{STAMP}"] = (json.dumps(manifest(v, rel), indent=1) + "\n").encode()
    return out


# ============================================================ the MCP tools' answers (stdio here, HTTP in worker/)
def tool_list(cat):
    return [{"name": e["name"], "title": e["title"], "purpose": e["purpose"], "versions": e["versions"],
             "latest": e["latest"]} for e in cat["components"]]


def tool_component(cat, e, version, files, released_):
    return {"name": e["name"], "version": version, "released": released_,
            "files": {f: files[f].decode() if isinstance(files[f], bytes) else files[f] for f in files},
            "file_urls": {f: f"{SITE}/{version}/{f}" for f in files} if released_ else {},
            "contract": e["contract"], "usage": e["usage"], "api": e["api"], "theming": e["theming"],
            "accessibility": e["accessibility"], "reduced_motion": e["reduced_motion"], "no_script": e["no_script"],
            "pinned_copies": cat["pinned_copies"]}
