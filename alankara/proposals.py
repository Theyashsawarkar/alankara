"""Proposals: a component an agent uploads is never published. It is checked against PROPOSAL_RULES (the same rules
the remote Worker applies), written as a draft (components/<name>/ with status = "draft", left out of dist/,
releases, the catalogue and the site), smoke-tested in a browser, and waits for the user's `alankara approve`.
No MCP tool can approve (ADR 0004)."""
import json
import os
import re
import shutil
import subprocess
import time

from . import catalogue as C

R = C.PROPOSAL_RULES
FIELDS = ("name", "title", "purpose", "description", "js", "css", "markup", "demo_html")
PRIVATE_PATTERNS = os.path.expanduser("~/.config/git/private-patterns")   # this machine only; never echoed


def _private_patterns():
    """The user's own private strings (the secret-scan's list), as compiled regexes. Their text is never shown."""
    out = []
    try:
        for n, line in enumerate(open(PRIVATE_PATTERNS, encoding="utf-8"), 1):
            line = line.strip()
            if line and not line.startswith("#"):
                try:
                    out.append((n, re.compile(line, re.I)))
                except re.error:
                    out.append((n, re.compile(re.escape(line), re.I)))
    except OSError:
        pass
    return out


def validate(args, root=C.ROOT, private=True):
    """Every problem with a proposal, as plain sentences (an empty list: it passes)."""
    p = []
    a = {k: args.get(k) or "" for k in FIELDS}
    for k in FIELDS:
        if not isinstance(a[k], str):
            p.append(f"{k} must be text")
            a[k] = ""
    if not re.match(R["name"], a["name"]):
        p.append("name must be a slug: a lower-case letter, then lower-case letters, digits or -, 2 to 31 long")
    elif a["name"] in R["reserved"] or a["name"] in C.components(root):
        p.append(f"name {a['name']!r} is taken")
    for k in ("title", "purpose", "js", "css", "markup", "demo_html"):
        if not a[k].strip():
            p.append(f"{k} is empty")
    for k, cap in R["caps"].items():
        size = sum(len(a[f].encode()) for f in FIELDS) if k == "total" else len(a.get(k, "").encode())
        if size > cap:
            p.append(f"{k} is {size} bytes; the cap is {cap}")
    for rule in R["forbidden"]:
        for f in rule["in"]:
            if re.search(rule["pattern"], a[f]):
                p.append(f"{f} has {rule['why']}")
    for rule in R["secrets"]:
        for f in FIELDS:
            if re.search(rule["pattern"], a[f]):
                p.append(f"{f} has {rule['why']}")
    code = a["js"] + "\n" + a["css"]
    if re.search(R["motion"]["if"], code) and not re.search(R["motion"]["needs"], code):
        p.append("it moves but ignores reduced motion: honour prefers-reduced-motion (CSS) or Alankara.still() (JS)")
    if private:
        for n, rx in _private_patterns():
            for f in FIELDS:
                if rx.search(a[f]):
                    p.append(f"{f} matches the user's private pattern on line {n} of ~/.config/git/private-patterns")
    return p


def _toml_str(s):
    return json.dumps(s, ensure_ascii=False)   # a JSON string is a valid TOML basic string


def demo_page(name, title, demo_html):
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title} (draft) · Alaṅkāra</title>
<link rel="stylesheet" href="{name}.css">
<style>:root{{color-scheme:dark}}html{{background:#000;color:#f4f4f2;font:400 15px/1.6 ui-sans-serif,system-ui,sans-serif}}body{{margin:0;padding:24px}}</style>
<script src="../core/core.js" defer></script>
<script src="{name}.js" defer></script>
</head>
<body>
{demo_html}
</body>
</html>
"""


def write_draft(args, root=C.ROOT, by="an AI agent"):
    name = args["name"]
    d = os.path.join(root, "components", name)
    if os.path.exists(d):
        meta = os.path.join(d, "component.toml")
        if not (os.path.isfile(meta) and 'status = "draft"' in open(meta).read()):
            raise FileExistsError(f"components/{name}/ exists and isn't a draft")
        shutil.rmtree(d)   # a new version of the same proposal replaces the old draft
    os.makedirs(d)
    open(os.path.join(d, f"{name}.js"), "w").write(args["js"].rstrip() + "\n")
    open(os.path.join(d, f"{name}.css"), "w").write(args["css"].rstrip() + "\n")
    open(os.path.join(d, "demo.html"), "w").write(demo_page(name, args["title"], args["demo_html"]))
    open(os.path.join(d, "component.toml"), "w").write(f"""# A proposal waiting for the user's approval (`alankara approve {name}`). Until then it is in nothing that ships.
status = "draft"
proposed_by = {_toml_str(by)}
proposed_at = {_toml_str(time.strftime("%Y-%m-%dT%H:%M:%S%z"))}
name = {_toml_str(name)}
title = {_toml_str(args["title"])}
purpose = {_toml_str(args["purpose"])}
since = ""
files = [{_toml_str(name + ".js")}, {_toml_str(name + ".css")}, {_toml_str(name + ".mjs")}]
play = "demo.html"
markup = {_toml_str(args["markup"])}
contract = {_toml_str(args.get("description") or "")}
usage = ""
api = ""
accessibility = ""
reduced_motion = ""
no_script = ""
""")
    return d


def smoke(path, root=C.ROOT):
    """Load a page in a headless browser, normally and with reduced motion: no console errors, no page errors,
    something visible. Uses Playwright when it's there (NODE_PATH or ALANKARA_NODE_PATH); never installs it."""
    env = dict(os.environ)
    if env.get("ALANKARA_NODE_PATH"):
        env["NODE_PATH"] = env["ALANKARA_NODE_PATH"]
    if not shutil.which("node"):
        return {"ran": False, "why": "node isn't installed"}
    try:
        r = subprocess.run(["node", os.path.join(root, "tests", "smoke.cjs"), "file://" + os.path.abspath(path)],
                           capture_output=True, text=True, timeout=120, env=env)
    except subprocess.TimeoutExpired:
        return {"ran": True, "ok": False, "lines": ["timed out after 120 s"]}
    if r.returncode == 3:
        return {"ran": False, "why": "Playwright isn't available (set ALANKARA_NODE_PATH to a node_modules that has it)"}
    return {"ran": True, "ok": r.returncode == 0, "lines": (r.stdout + r.stderr).strip().splitlines()}


def propose(args, root=C.ROOT, by="an AI agent (alankara mcp)"):
    problems = validate(args, root)
    if problems:
        return {"accepted": False, "problems": problems,
                "next": "Fix these and call propose_component again. Nothing was written."}
    d = write_draft(args, root, by)
    result = smoke(os.path.join(d, "demo.html"), root)
    rel = os.path.relpath(d, root)
    record = {"checked_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "rules": "passed", "smoke": result}
    open(os.path.join(d, "checks.json"), "w").write(json.dumps(record, indent=1) + "\n")
    return {"accepted": True, "draft": rel + "/", "status": "draft", "checks": record,
            "next": f"It is a draft: it's in nothing that ships. The user reviews it (open {rel}/demo.html) and "
                    f"approves it with `alankara approve {args['name']}`; you can't approve it."}


def drafts(root=C.ROOT):
    out = []
    for name, meta in C.components(root, drafts=True).items():
        if meta.get("status") != "draft":
            continue
        cp = os.path.join(root, "components", name, "checks.json")
        checks = json.load(open(cp)) if os.path.exists(cp) else None
        out.append({"name": name, "title": meta.get("title"), "purpose": meta.get("purpose"),
                    "proposed_by": meta.get("proposed_by"), "proposed_at": meta.get("proposed_at"),
                    "draft": f"components/{name}/", "checks": checks})
    return out


def approve(name, root=C.ROOT):
    """The user's step (the CLI only): the draft leaves draft status and joins the library (next build, release)."""
    p = os.path.join(root, "components", name, "component.toml")
    if not os.path.isfile(p):
        raise FileNotFoundError(f"no component {name!r}")
    text = open(p).read()
    if 'status = "draft"' not in text:
        raise ValueError(f"{name} isn't a draft")
    text = re.sub(r'(?m)^# A proposal waiting.*\n', "", text)
    text = re.sub(r'(?m)^status = "draft"\n', "", text)
    text = re.sub(r'(?m)^since = ""$', f"since = {_toml_str(C.VERSION)}", text)
    open(p, "w").write(text)
    return p
