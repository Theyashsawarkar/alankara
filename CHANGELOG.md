# Changelog

Newest first. Releases are tags (`vX.Y.Z`).

## Unreleased

- **The remote MCP is live** at https://alankara-mcp.theyashsawarkar.dev/mcp (the Worker in `worker/`, on Cloudflare): any agent can list and fetch the components; proposing one needs a token and opens a draft pull request here, which only the user merges. `llms.txt` says so (`REMOTE_LIVE`). The Worker's route moved above `[vars]` in `wrangler.toml` (under it, it was read as a variable).

## v0.1.1 -- 2026-12-19

- **A site's own `nav.querySelector(".brand")` found the logo's copy inside the capsule.** The capsule was the nav's
  first child, so the portfolio's test (and any code asking the nav for its home link or tab row) got the copy, not
  the real one. The capsule is now the nav's last child; it still floats above the tabs by its z-index, so nothing
  looks different.

## v0.1.0 -- 2026-12-19

The first release: the library, and its first component.

- **The dock**, from theyashsawarkar.dev: the gliding lens (a critically damped spring in 1/120 s steps, stretching
  along its path; names open only on real pointer movement, to their exact width) and the near-white capsule with a
  dark copy of the tab row inside it.
- **The capsule always travels.** Home is a place too: arriving there the capsule fades out, three times quicker than
  it travels, and leaving it fades in on the way; a copy of the logo rides inside it. It never pops up anywhere.
- **Home's current look is its hover look** (the lens's glass, no white ring), and the logo in the dock is always round.
- **One-page sites:** a click glides the page (slow in, slow out, paced by distance; the reader's wheel, touch or keys
  stop it) and the capsule goes straight to the tab while the scroll spy waits; the hash is set after the glide.
- **Multi-page sites:** `setCurrent()` for a site's own page transitions.
- **Pinned copies:** `alankara sync <site> [--check]` copies a release in with a stamp, and checks it in CI.
- **For agents:** `alankara mcp` (list, get, usage, propose, list proposals), `components.json` and `llms.txt` on the
  site, and a remote MCP Worker (not deployed). Proposals are drafts until you run `alankara approve`.
- **The site:** a gallery of every component, live, with switches, code and copy buttons.
