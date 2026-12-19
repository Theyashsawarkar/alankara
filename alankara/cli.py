"""alankara: build the components, copy a release into a site (pinned copy), check a site's copy, serve the MCP.

    alankara build [--check]                      write dist/ from components/ (--check: exit 1 if it's stale)
    alankara sync <site-dir> [--to DIR] [--version vX.Y.Z]
                                                  copy a release's files into <site-dir>/DIR (assets/alankara)
                                                  with a stamp (alankara.json: version, each file's sha256)
    alankara sync <site-dir> [--to DIR] --check   exit 1 unless the site's copy is exactly a released version
    alankara list                                 components and their releases
    alankara proposals                            drafts agents proposed, waiting for you
    alankara approve <name>                       take a draft into the library (yours to run; no tool can)
    alankara mcp                                  the MCP server on stdio, for AI agents
    alankara --version
"""
import json
import logging
import os
import sys
import urllib.request

from . import VERSION
from . import catalogue as C


def die(msg, code=1):
    print(f"alankara: {msg}", file=sys.stderr)
    return code


def cmd_build(args):
    files = C.build_dist()
    stale = []
    for rel, data in files.items():
        p = os.path.join(C.ROOT, rel)
        if (open(p, "rb").read() if os.path.exists(p) else None) != data:
            stale.append(rel)
            if "--check" not in args:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                open(p, "wb").write(data)
    if "--check" in args:
        if stale:
            return die("dist/ is out of date; run alankara build:\n  " + "\n  ".join(stale))
        print("dist/ is up to date")
        return 0
    print(f"dist/: {len(files)} files, {len(stale)} changed")
    return 0


def _opt(args, name, default=None):
    if name in args:
        i = args.index(name)
        if i + 1 >= len(args):
            raise SystemExit(die(f"{name} needs a value", 2))
        v = args[i + 1]
        del args[i:i + 2]
        return v
    return default


def released_manifest(version):
    """A release's stamp: from this checkout's tags, else from the site (a site's CI has no checkout)."""
    if version in C.tags():
        files = C.release_files(version)
        return C.manifest(version, files) if files else None
    try:
        with urllib.request.urlopen(f"{C.SITE}/{version}/{C.STAMP}", timeout=20) as r:
            return json.loads(r.read())
    except Exception:   # noqa: BLE001 (offline or no such release: reported as not released)
        return None


def cmd_sync(args):
    args = list(args)
    check = "--check" in args
    if check:
        args.remove("--check")
    to = _opt(args, "--to", C.DEFAULT_DIR)
    version = _opt(args, "--version")
    if len(args) != 1:
        return die("usage: alankara sync <site-dir> [--to DIR] [--version vX.Y.Z] [--check]", 2)
    dest = os.path.join(args[0], to)
    if check:
        return check_copy(dest)
    ts = C.tags()
    if not ts:
        return die("nothing is released yet (tag a vX.Y.Z first)")
    v = version if version is None or version.startswith("v") else "v" + version
    v = v or ts[-1]
    if v not in ts:
        return die(f"no release {v}; released: {', '.join(ts)}")
    files = C.release_files(v)
    os.makedirs(dest, exist_ok=True)
    stamp_path = os.path.join(dest, C.STAMP)
    if os.path.exists(stamp_path):   # a file the previous release had and this one hasn't goes
        for old in json.load(open(stamp_path)).get("files", {}):
            if old not in files and os.path.exists(os.path.join(dest, old)):
                os.remove(os.path.join(dest, old))
    for n, data in files.items():
        open(os.path.join(dest, n), "wb").write(data)
    open(stamp_path, "w").write(json.dumps(C.manifest(v, files), indent=1) + "\n")
    print(f"{dest}: Alaṅkāra {v} ({', '.join(sorted(files))})")
    return 0


def check_copy(dest):
    stamp_path = os.path.join(dest, C.STAMP)
    if not os.path.exists(stamp_path):
        return die(f"{dest}: no {C.STAMP}; copy a release in with alankara sync")
    try:
        stamp = json.load(open(stamp_path))
    except ValueError:
        return die(f"{stamp_path}: not JSON")
    v = stamp.get("version", "")
    rel = released_manifest(v)
    if rel is None:
        return die(f"{dest}: {v or 'no version'} is not a released version")
    bad = []
    if stamp.get("files") != rel["files"]:
        bad.append(f"{C.STAMP} differs from release {v}'s")
    for n, want in rel["files"].items():
        p = os.path.join(dest, n)
        if not os.path.exists(p):
            bad.append(f"{n}: missing")
        elif C.sha(open(p, "rb").read()) != want:
            bad.append(f"{n}: changed (it must be exactly {v}'s; change the library, not the copy)")
    if bad:
        return die(f"{dest} is not Alaṅkāra {v}:\n  " + "\n  ".join(bad))
    print(f"{dest}: Alaṅkāra {v}, unchanged")
    return 0


def cmd_list(_args):
    for e in C.components_json()["components"]:
        print(f"{e['name']:<10} {', '.join(e['versions']) or 'unreleased':<20} {e['purpose']}")
    return 0


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr, format="alankara: %(message)s")
    if not args or args[0] in ("-h", "--help", "help"):
        print(__doc__.strip())
        return 0
    if args[0] == "--version":
        print(f"alankara {VERSION}")
        return 0
    cmd, rest = args[0], args[1:]
    if cmd == "build":
        return cmd_build(rest)
    if cmd == "sync":
        return cmd_sync(rest)
    if cmd == "list":
        return cmd_list(rest)
    if cmd == "proposals":
        from . import proposals
        for d in proposals.drafts():
            smoke = (d["checks"] or {}).get("smoke", {})
            state = "smoke ok" if smoke.get("ok") else ("smoke failed" if smoke.get("ran") else "smoke not run")
            print(f"{d['name']:<16} {state:<14} {d['proposed_at']}  {d['purpose']}")
        return 0
    if cmd == "approve":
        if len(rest) != 1:
            return die("usage: alankara approve <name>", 2)
        from . import proposals
        try:
            p = proposals.approve(rest[0])
        except (FileNotFoundError, ValueError) as e:
            return die(str(e))
        cmd_build([])
        print(f"{rest[0]} approved ({os.path.relpath(p, C.ROOT)}). Next: fill in its usage, api, accessibility and "
              "[[controls]], add a CHANGELOG entry, commit, and tag a release.")
        return 0
    if cmd == "mcp":
        from . import mcp
        return mcp.serve()
    return die(f"unknown command {cmd!r} (alankara --help)", 2)
