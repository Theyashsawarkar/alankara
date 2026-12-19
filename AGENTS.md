# alankara -- notes for agents

Alaṅkāra: our own framework-free UI/UX component library (plain JS and CSS, no dependencies). The first component is the dock (the portfolio's navbar, theyashsawarkar.dev, the reference). ADRs in docs/adr/ have the why.

- **Components** live in `components/<name>/`: `<name>.js` (fills `globalThis.Alankara`, never `export`), `<name>.css` (themed by `--ak-*`), `component.toml` (the one description: contract, usage, API, theming, accessibility, controls for the gallery, changes) and `play.html` (the gallery's live page). Shared motion is `components/core/core.js`. `bin/alankara build` writes `dist/`; commit both.
- **Motion** is `cubic-bezier(.65,0,.35,1)` over 1 s (colours .8 s), critically damped springs in 1/120 s steps, standard JS/CSS only (identical in Chromium, Firefox, WebKit). Reduced motion (`prefers-reduced-motion` or `html[data-ak-motion=reduce]`) stops every move and everything still works; without the script the current place is still drawn. Every corner is rounded.
- **Pinned copies** (ADR 2): sites get releases through `alankara sync`, never a CDN, and never edit the copy.
- **Agents** (ADRs 3, 4): `alankara mcp`, the site's `components.json`/`llms.txt` and `worker/` all come from `alankara/catalogue.py`. Proposals are drafts (`status = "draft"`), left out of everything that ships; only the user runs `alankara approve`. Never add an MCP tool that approves, publishes or deploys. Don't deploy the Worker or touch Cloudflare or GitHub settings: that's the user's call.
- **Tests:** `python3 -m unittest discover -s tests`, `node --test tests/worker.test.mjs`, and in a browser (one at a time on this laptop): `tests/dock-check.cjs` on the demos and `tests/gallery-check.cjs` on the built site, in Chromium and Firefox. Made-up data only.
- **The site** (docs/) is built by the family's shared `scripts/build-site.py` (identical in every tool repo; the gallery comes from `alankara/site.py` through site.toml `generate`). Rebuild after a release; preview locally before anything is published.
- Every change: a CHANGELOG entry; a release bumps `VERSION` (alankara/__init__.py) and is a `vX.Y.Z` tag.
