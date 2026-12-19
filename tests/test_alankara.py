"""The CLI (build, sync, check, approve), the catalogue, the stdio MCP and proposals. Made-up data only.

Each test that needs releases works on a throwaway copy of the library (its own git repository and tags), never on
this checkout's tags."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from alankara import catalogue as C  # noqa: E402
from alankara import proposals as P  # noqa: E402

GOOD = {
    "name": "glow-chip", "title": "Glow chip", "purpose": "A small rounded chip that brightens under the pointer.",
    "description": "`span.glow-chip` holds a short label.",
    "js": "(function(G){const A=G.Alankara=G.Alankara||{};A.glowChip=function(el){if(A.still&&A.still())return;"
          "el.addEventListener('pointerenter',()=>el.classList.add('lit'));el.addEventListener('pointerleave',()=>el.classList.remove('lit'));};})(globalThis);",
    "css": ".glow-chip{display:inline-block;padding:6px 14px;border-radius:999px;background:#1d1e22;color:#f4f4f2;"
           "transition:background-color .8s cubic-bezier(.65,0,.35,1)}.glow-chip.lit{background:#2c2e34}"
           "@media (prefers-reduced-motion:reduce){.glow-chip{transition:none}}",
    "markup": '<span class="glow-chip">Hello</span>',
    "demo_html": '<span class="glow-chip" id="c">Hello</span><script>addEventListener("DOMContentLoaded",()=>Alankara.glowChip(document.getElementById("c")))</script>',
}


def git(root, *args):
    return subprocess.run(["git", "-C", root, *args], capture_output=True, text=True, check=True)


def copy_library(tag="v0.1.0"):
    """A throwaway copy of the library with its own repository and one release."""
    tmp = tempfile.mkdtemp(prefix="alankara-test-")
    for d in ("alankara", "bin", "components", "dist", "tests"):
        shutil.copytree(os.path.join(ROOT, d), os.path.join(tmp, d), ignore=shutil.ignore_patterns("__pycache__"))
    for d in os.listdir(os.path.join(tmp, "components")):   # this checkout's drafts aren't part of the copy
        meta = os.path.join(tmp, "components", d, "component.toml")
        if os.path.isfile(meta) and 'status = "draft"' in open(meta).read():
            shutil.rmtree(os.path.join(tmp, "components", d))
    git(tmp, "init", "-q", "-b", "main")
    git(tmp, "config", "user.email", "test@example.com")
    git(tmp, "config", "user.name", "Test")
    git(tmp, "add", "-A")
    git(tmp, "commit", "-q", "-m", "test release")
    if tag:
        git(tmp, "tag", tag)
    return tmp


def run(root, *args, **kw):
    return subprocess.run([sys.executable, os.path.join(root, "bin", "alankara"), *args], capture_output=True, text=True, **kw)


class Build(unittest.TestCase):
    def test_dist_is_fresh(self):
        self.assertEqual(run(ROOT, "build", "--check").returncode, 0, "run bin/alankara build and commit dist/")

    def test_dist_works_as_script_and_module(self):
        js = C.build_dist()["dist/dock.js"].decode()
        self.assertNotIn("export ", js)
        self.assertNotIn("__ALANKARA_VERSION__", js)
        self.assertIn('A.version = "' + C.VERSION + '"', js)
        self.assertIn('import "./dock.js"', C.build_dist()["dist/dock.mjs"].decode())


class Sync(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = copy_library()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.lib, ignore_errors=True)

    def test_sync_then_check(self):
        site = tempfile.mkdtemp()
        r = run(self.lib, "sync", site)
        self.assertEqual(r.returncode, 0, r.stderr)
        dest = os.path.join(site, "assets", "alankara")
        stamp = json.load(open(os.path.join(dest, "alankara.json")))
        self.assertEqual(stamp["version"], "v0.1.0")
        self.assertEqual(sorted(stamp["files"]), ["dock.css", "dock.js", "dock.mjs"])
        self.assertEqual(run(self.lib, "sync", site, "--check").returncode, 0)
        # an edited copy fails
        with open(os.path.join(dest, "dock.css"), "a") as f:
            f.write("/* edited */\n")
        r = run(self.lib, "sync", site, "--check")
        self.assertEqual(r.returncode, 1)
        self.assertIn("dock.css: changed", r.stderr)
        # a missing file fails
        run(self.lib, "sync", site)
        os.remove(os.path.join(dest, "dock.js"))
        self.assertIn("dock.js: missing", run(self.lib, "sync", site, "--check").stderr)
        shutil.rmtree(site)

    def test_custom_dir_and_version(self):
        site = tempfile.mkdtemp()
        self.assertEqual(run(self.lib, "sync", site, "--to", "static/ui", "--version", "0.1.0").returncode, 0)
        self.assertTrue(os.path.exists(os.path.join(site, "static", "ui", "dock.js")))
        self.assertEqual(run(self.lib, "sync", site, "--to", "static/ui", "--check").returncode, 0)
        self.assertNotEqual(run(self.lib, "sync", site, "--version", "v9.9.9").returncode, 0)
        shutil.rmtree(site)

    def test_unreleased_stamp_fails(self):
        site = tempfile.mkdtemp()
        run(self.lib, "sync", site)
        p = os.path.join(site, "assets", "alankara", "alankara.json")
        s = json.load(open(p))
        s["version"] = "v0.0.1"
        json.dump(s, open(p, "w"))
        env = dict(os.environ, no_proxy="*", https_proxy="http://127.0.0.1:9")   # no network: the site can't vouch either
        r = run(self.lib, "sync", site, "--check", env=env)
        self.assertEqual(r.returncode, 1)
        self.assertIn("not a released version", r.stderr)
        shutil.rmtree(site)

    def test_no_stamp_fails(self):
        site = tempfile.mkdtemp()
        self.assertEqual(run(self.lib, "sync", site, "--check").returncode, 1)
        shutil.rmtree(site)


class Mcp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lib = copy_library()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.lib, ignore_errors=True)

    def session(self, *msgs):
        inp = "\n".join(json.dumps(m) for m in msgs) + "\n"
        r = run(self.lib, "mcp", input=inp, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        return [json.loads(line) for line in r.stdout.splitlines()]

    def call(self, name, args=None, mid=2):
        out = self.session({"jsonrpc": "2.0", "id": mid, "method": "tools/call", "params": {"name": name, "arguments": args or {}}})
        return out[0]["result"]

    def test_initialize_and_list(self):
        out = self.session({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
                           {"jsonrpc": "2.0", "method": "notifications/initialized"},
                           {"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        self.assertEqual(len(out), 2)   # the notification gets no answer
        self.assertIn("pinned copy", out[0]["result"]["instructions"])
        names = [t["name"] for t in out[1]["result"]["tools"]]
        self.assertEqual(names, ["list_components", "get_component", "get_usage", "propose_component", "list_proposals"])
        self.assertFalse(any("approve" in n for n in names), "no tool may approve")

    def test_tools(self):
        lst = json.loads(self.call("list_components")["content"][0]["text"])
        self.assertEqual(lst[0]["name"], "dock")
        self.assertEqual(lst[0]["latest"], "v0.1.0")
        comp = json.loads(self.call("get_component", {"name": "dock"})["content"][0]["text"])
        self.assertTrue(comp["released"])
        self.assertIn("Alankara.dock", comp["files"]["dock.js"])
        self.assertIn("nav.dock", comp["files"]["dock.css"])
        for k in ("contract", "usage", "api", "theming", "accessibility", "reduced_motion", "no_script", "pinned_copies"):
            self.assertTrue(comp[k], k)
        self.assertIn("--ak-ink", comp["theming"])
        usage = self.call("get_usage", {"name": "dock"})["content"][0]["text"]
        self.assertIn("alankara sync <site-dir> --to assets/alankara", usage)
        self.assertIn("Never load them from the Alaṅkāra site or a CDN", usage)

    def test_errors(self):
        self.assertTrue(self.call("get_component", {"name": "nope"})["isError"])
        self.assertTrue(self.call("get_component", {"name": "dock", "version": "v9.0.0"})["isError"])
        out = self.session({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "approve", "arguments": {}}})
        self.assertEqual(out[0]["error"]["code"], -32602)
        out = self.session({"jsonrpc": "2.0", "id": 4, "method": "nope"})
        self.assertEqual(out[0]["error"]["code"], -32601)


class Proposals(unittest.TestCase):
    def problems(self, **change):
        return P.validate(dict(GOOD, **change), private=False)

    def test_good_passes(self):
        self.assertEqual(self.problems(), [])

    def test_rules(self):
        cases = {
            "name": ("Bad Name", "slug"), "js": ("fetch('/x')", "network fetch"),
            "css": (GOOD["css"] + "@import url(x.css);", "@import"),
        }
        for field, (value, want) in cases.items():
            self.assertTrue(any(want in p for p in self.problems(**{field: value})), field)
        self.assertTrue(any("taken" in p for p in self.problems(name="dock")))
        self.assertTrue(any("taken" in p for p in self.problems(name="core")))
        self.assertTrue(any("eval" in p for p in self.problems(js=GOOD["js"] + "eval('1')")))
        self.assertTrue(any("eval" in p for p in self.problems(js=GOOD["js"] + "setTimeout('x()', 9)")))
        self.assertTrue(any("square corner" in p for p in self.problems(css=GOOD["css"] + ".x{border-radius:0}")))
        self.assertTrue(any("external" in p for p in self.problems(markup='<img src="https://example.com/a.png">')))
        self.assertTrue(any("reduced motion" in p for p in self.problems(js="(function(){})();", css=".a{transition:opacity 1s;border-radius:9px}")))
        self.assertTrue(any("email" in p for p in self.problems(markup="<span>someone@realmail.test.io</span>")))
        self.assertEqual([p for p in self.problems(markup="<span>name@example.com</span>") if "email" in p], [])
        self.assertTrue(any("phone" in p for p in self.problems(markup="<span>Call 9876543210</span>")))
        self.assertTrue(any("GitHub token" in p for p in self.problems(js=GOOD["js"] + "//ghp_" + "a" * 36)))
        self.assertTrue(any("cap" in p for p in self.problems(js=GOOD["js"] + " " * 70000)))
        self.assertTrue(any("whole page" in p for p in self.problems(demo_html="<html><body>x</body></html>")))

    def test_draft_is_kept_out_until_approved(self):
        lib = copy_library()
        try:
            os.environ.setdefault("ALANKARA_NODE_PATH", os.environ.get("NODE_PATH", ""))
            res = P.propose(GOOD, root=lib)
            self.assertTrue(res["accepted"], res)
            self.assertEqual(res["status"], "draft")
            d = os.path.join(lib, "components", "glow-chip")
            self.assertTrue(os.path.exists(os.path.join(d, "demo.html")))
            self.assertIn('status = "draft"', open(os.path.join(d, "component.toml")).read())
            smoke = res["checks"]["smoke"]
            if smoke["ran"]:
                self.assertTrue(smoke["ok"], smoke)
            # out of everything that ships
            self.assertNotIn("glow-chip", C.components(lib))
            self.assertNotIn("dist/glow-chip.js", C.build_dist(lib))
            self.assertNotIn("glow-chip", json.dumps(C.components_json(lib)))
            self.assertEqual([x["name"] for x in P.drafts(lib)], ["glow-chip"])
            # a bad proposal writes nothing
            bad = P.propose(dict(GOOD, name="other", js="eval('x')"), root=lib)
            self.assertFalse(bad["accepted"])
            self.assertFalse(os.path.exists(os.path.join(lib, "components", "other")))
            # the user approves
            r = run(lib, "approve", "glow-chip")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("glow-chip", C.components(lib))
            self.assertIn("dist/glow-chip.js", C.build_dist(lib))
            self.assertEqual(P.drafts(lib), [])
        finally:
            shutil.rmtree(lib, ignore_errors=True)


class Catalogue(unittest.TestCase):
    def test_rules_are_portable(self):
        """The Worker runs these as JS RegExps: no Python-only syntax."""
        for r in C.PROPOSAL_RULES["forbidden"] + C.PROPOSAL_RULES["secrets"]:
            self.assertNotRegex(r["pattern"], r"\(\?P<|\(\?<[=!]|\\A|\\Z|\(\?[aiLmsux]", r["pattern"])

    def test_llms_txt(self):
        txt = C.llms_txt(C.components_json())
        self.assertTrue(txt.startswith("# Alaṅkāra"))
        self.assertIn("components.json", txt)
        self.assertIn("list_components", txt)


if __name__ == "__main__":
    unittest.main()
