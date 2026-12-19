"""The site's own pages (site.toml `generate = "alankara.site:files"`, called by the shared scripts/build-site.py):
the catalogue for agents (components.json, llms.txt, each release's files), the gallery (every approved component,
live, with its controls, code and changelog) and one page per component. Made from the components' manifests, so a
component appears here as soon as it's approved and released."""
import html
import json
import os
from urllib.parse import urlencode

from . import catalogue as C

esc = html.escape


def _play(root, name, meta, ver):
    """The component's live page for the site: its paths pointed at the release the gallery shows."""
    src = open(os.path.join(root, "components", name, meta.get("play", "play.html"))).read()
    src = src.replace("../../dist/", f"../{ver}/").replace("../../assets/", "../assets/")
    src = src.replace('<script src="../core/core.js" defer></script>\n', "")   # an approved draft's demo: the dist file carries core
    return src.replace(f'href="{name}.css"', f'href="../{ver}/{name}.css"').replace(f'src="{name}.js"', f'src="../{ver}/{name}.js"')


def _defaults(meta):
    return {c["key"]: c.get("default", c["options"][0][0]) for c in meta.get("controls", [])}


def _code(kind, label, text, on=False):
    return (f'<div class="c-panel" role="tabpanel" data-panel="{kind}" aria-label="{esc(label)}"{"" if on else " hidden"}>'
            f'<pre class="snippet"><code>{esc(text.strip())}</code><button class="copy" type="button">Copy</button></pre></div>')


def card(e, meta, files, ver, up, own=False):
    """One component: live, its switches, its code with copy buttons, the sync command, its version and changes."""
    name = e["name"]
    query = urlencode(_defaults(meta))
    ctrls = "".join(
        f'<div class="seg" role="radiogroup" aria-label="{esc(c["label"])}" data-key="{esc(c["key"])}"><span class="seg-l" aria-hidden="true">{esc(c["label"])}</span>'
        + "".join(f'<button type="button" role="radio" aria-checked="{"true" if v == c.get("default", c["options"][0][0]) else "false"}" data-value="{esc(v)}">{esc(t)}</button>'
                  for v, t in c["options"]) + "</div>"
        for c in meta.get("controls", []))
    sync = (f"alankara sync <site-dir> --to {C.DEFAULT_DIR}" + (f" --version {ver}" if ver.startswith("v") else ""))
    tabs = [("markup", "Markup", meta.get("markup") or e["contract"]), ("js", f"{name}.js", files.get(f"{name}.js", "")),
            ("css", f"{name}.css", files.get(f"{name}.css", "")), ("mjs", f"{name}.mjs", files.get(f"{name}.mjs", "")), ("sync", "Sync", sync)]
    tabbar = "".join(f'<button type="button" role="tab" aria-selected="{"true" if i == 0 else "false"}" tabindex="{0 if i == 0 else -1}" data-tab="{k}">{esc(lbl)}</button>'
                     for i, (k, lbl, _) in enumerate(tabs))
    panels = "".join(_code(k, lbl, t, i == 0) for i, (k, lbl, t) in enumerate(tabs))
    changes = "".join(f'<li><b>{esc(c["version"])}</b> {esc(c["text"])}</li>' for c in reversed(meta.get("changes", [])))
    title = (f'<h2 id="{name}-h">{esc(e["title"])}</h2>' if own else
             f'<h2 id="{name}-h"><a href="{up}components/{name}.html">{esc(e["title"])}</a></h2>')
    chip = f'<span class="chip">{esc(ver)}</span>' if ver.startswith("v") else '<span class="chip wait">unreleased</span>'
    return f"""<article class="comp glass" id="{name}" aria-labelledby="{name}-h" data-name="{esc(name)}" data-title="{esc(e["title"])}" data-purpose="{esc(e["purpose"])}" data-since="{esc(e.get("since", ""))}">
  <div class="c-head">{title}{chip}</div>
  <p class="c-purpose">{esc(e["purpose"])}</p>
  <div class="c-stage"><iframe title="{esc(e["title"])}, live" src="{up}play/{name}.html?{query}" data-play="{up}play/{name}.html" loading="lazy"></iframe></div>
  {f'<div class="c-ctrls">{ctrls}</div>' if ctrls else ""}
  <div class="c-code"><div class="c-tabs" role="tablist" aria-label="{esc(e["title"])}'s code">{tabbar}</div>{panels}</div>
  {f'<details class="c-log"><summary>Changelog</summary><ul>{changes}</ul></details>' if changes else ""}
</article>"""


def _tabs(b, meta, depth):
    up = "../" * depth
    return (b.tab(f"{up}index.html", "tour", "Home") + b.tab(f"{up}guide.html", "docs", "Guide")
            + b.tab(f"{up}changelog.html", "release", "Changelog") + b.tab(f"{up}adr/index.html", "file", "Decisions")
            + b.extra_tabs(meta, depth, "gallery") + b.tab(f"{b.GH}/{meta['name']}", "github", "GitHub"))


def _page(b, meta, title, sub, body, depth):
    up = "../" * depth
    head = f"""<header class="doc-head wrap">
  <a class="brand" href="{up}index.html" aria-label="{esc(meta['name'])}, home"><img class="logo tile" src="{up}assets/logo.svg" alt="" width="56" height="56"><span aria-hidden="true">{esc(meta['name'])}</span></a>
  <h1>{esc(title)}</h1>
  <p class="sub">{b.inline(sub, lambda u: u)}</p>
</header>"""
    extra = f'\n<link rel="stylesheet" href="{up}assets/gallery.css">\n<script src="{up}assets/gallery.js" defer></script>'
    return b.shell(meta, f"{title} · {meta['name']}", sub, head + "\n" + body + "\n" + b.signoff(meta), depth, _tabs(b, meta, depth), extra).encode()


def files(root, b, meta):
    out = C.site_files(root)
    cat = json.loads(out["components.json"])
    comps = C.components(root)
    out["assets/gallery.css"] = open(os.path.join(root, "site", "gallery.css"), "rb").read()
    out["assets/gallery.js"] = open(os.path.join(root, "site", "gallery.js"), "rb").read()
    cards = []
    for e in cat["components"]:
        m = comps[e["name"]]
        ver = e["latest"]
        if ver:
            fs = {f: out[f"{ver}/{f}"].decode() for f in m["files"]}
        else:   # approved but not released yet: the checkout's dist, shown as unreleased
            ver = "next"
            dist = C.build_dist(root)
            fs = {f: dist["dist/" + f].decode() for f in m["files"]}
            for f, t in fs.items():
                out[f"next/{f}"] = t.encode()
        out[f"play/{e['name']}.html"] = _play(root, e["name"], m, ver).encode()
        cards.append(card(e, m, fs, ver, ""))
        # its own page: the card, then everything an integrator needs
        theming = "".join(f"<tr><td><code>{esc(k)}</code></td><td>{esc(v)}</td></tr>" for k, v in e["theming"].items())
        md = lambda t: b.markdown(t, lambda u: u)
        detail = f"""<section class="c-doc glass prose">
  <h2>Markup</h2>{md(e["contract"])}
  <h2>Usage</h2>{md(e["usage"])}
  <h2>API</h2>{md(e["api"])}
  {f'<h2>Theming</h2><table><thead><tr><th>Property</th><th>What it sets</th></tr></thead><tbody>{theming}</tbody></table>' if theming else ""}
  <h2>Accessibility</h2>{md(e["accessibility"])}
  <h2>Reduced motion</h2>{md(e["reduced_motion"])}
  <h2>Without the script</h2>{md(e["no_script"])}
</section>"""
        out[f"components/{e['name']}.html"] = _page(
            b, meta, e["title"], e["purpose"],
            f'<main class="wrap gallery one">{card(e, m, fs, ver, "../", own=True)}\n{detail}</main>', 1)
    n = len(cards)
    tools = f"""<div class="g-tools glass" role="search">
    <input type="search" id="g-q" placeholder="Search components" aria-label="Search components" autocomplete="off" spellcheck="false">
    <label class="g-sort"><span>Sort</span><select id="g-sort" aria-label="Sort components"><option value="name">By name</option><option value="new">Newest first</option></select></label>
    <span class="g-count" aria-live="polite">{n} component{"" if n == 1 else "s"}</span>
  </div>"""
    body = (f'<main class="wrap gallery">\n  {tools}\n  <div class="g-list">{"".join(cards)}</div>\n'
            f'  <p class="g-empty glass" hidden>No component matches that search. <button type="button" class="g-clear">Clear the search</button></p>\n</main>')
    out["gallery.html"] = _page(b, meta, "Gallery", "Every component, live: switch its options, then copy its markup, "
                                "code and the `alankara sync` command.", body, 0)
    return out
