# Alaṅkāra

<!-- identity -->
<p align="center">
  <img alt="Alaṅkāra logo" src="assets/logo.svg" width="72"><br>
  <b>काव्यशोभाकरान् धर्मानलंकारान् प्रचक्षते ।<br>
  ते चाद्यापि विकल्प्यन्ते कस्तान् कार्त्स्न्येन वक्ष्यति ॥</b><br>
  <i>The qualities that make poetry beautiful are called ornaments. They are still being devised today: who could describe them all?</i><br>
  <sub>Daṇḍin, Kāvyādarśa 2.1 (<a href="https://gretil.sub.uni-goettingen.de/gretil/corpustei/transformations/plaintext/sa_daNDin-kAvyAdarza1--2.1-144--2.310-368.txt">GRETIL, R. Grünendahl's edition</a>)</sub>
</p>
<!-- /identity -->

**Alaṅkāra** (अलंकार) means *ornament*: in Sanskrit poetics, the figures that make a poem beautiful. Here it is our
own UI/UX component library: framework-free JS and CSS that every one of our sites copies in, starting with the dock.

<p align="center">
  <b>Our own UI/UX components, framework-free: plain JS and CSS that move like water, copied into each site as a pinned release.</b>
</p>

## Contents

- [Features](#features)
- [Install](#install)
- [Usage](#usage)
- [Components](#components)
- [For AI agents](#for-ai-agents)
- [Configuration](#configuration)
- [Development](#development)
- [License](#license)

## Features

- **The dock:** the floating bottom navbar of theyashsawarkar.dev, now shared: icon tabs whose names open to their exact width, a tinted glass lens that glides under the pointer, and a near-white capsule that always travels to where you are, Home included.
- **Framework-free:** one JS file (a plain script that also works inside an ES module) and one CSS file per component, no dependencies, no build step in your site.
- **Pinned copies:** `alankara sync` copies one released version into a site with a stamp; `--check` fails CI when the copy isn't exactly a release.
- **The same everywhere:** standard JS and CSS only, tested in Chromium and Firefox; motion is `cubic-bezier(.65,0,.35,1)` over 1 s.
- **Reduced motion and no script:** nothing moves with reduced motion, and without the script the current place is still drawn.
- **For agents:** an MCP server (local over stdio, remote over HTTP) and a static catalogue (`components.json`, `llms.txt`); agents can also propose new components, which wait for your approval.
- **A gallery:** every component live on the site, with switches for its options, its code with copy buttons, and its changelog.

## Install

Clone the library once; it is the command that copies releases into your sites.

```sh
git clone https://github.com/Theyashsawarkar/alankara ~/personal/alankara
ln -s ~/personal/alankara/bin/alankara ~/.local/bin/alankara
```

### Requirements

- Python 3.11 or newer (standard library only)
- git (releases are tags)
- For the tests: Node 18+ and Playwright (`tests/dock-check.cjs` installs it on first use when it can't find one)

## Usage

Copy the newest release into a site, then load its files:

```sh
alankara sync ~/personal/my-site --to assets/alankara            # the newest release
alankara sync ~/personal/my-site --to assets/alankara --version v0.1.0
alankara sync ~/personal/my-site --to assets/alankara --check    # in CI: exit 1 unless it's exactly a release
```

```html
<link rel="stylesheet" href="assets/alankara/dock.css">   <!-- before your own stylesheet -->
<script src="assets/alankara/dock.js" defer></script>
<script>addEventListener("DOMContentLoaded", () => Alankara.dock(document.querySelector("nav.dock"), { mode: "sections" }))</script>
```

The copy is never edited: change the library, release, sync again ([ADR 2](docs/adr/0002-pinned-copies.md)).

Every command:

| Command | What it does |
|---|---|
| `alankara sync <site> [--to DIR] [--version vX.Y.Z]` | Copy a release into `<site>/DIR` (default `assets/alankara`) with its stamp `alankara.json` |
| `alankara sync <site> [--to DIR] --check` | Exit 1 unless the copy is exactly a released version |
| `alankara build [--check]` | Write `dist/` from `components/` |
| `alankara list` | Components and their releases |
| `alankara proposals` | Components agents proposed, waiting for you |
| `alankara approve <name>` | Take a proposal into the library (yours alone; no tool can) |
| `alankara mcp` | The MCP server on stdio |

## Components

### The dock

<p align="center"><img alt="The dock: the near-white capsule on Ideas, the gliding lens on Docs" src="assets/screenshots/dock.png" width="400"></p>

`nav.dock` holds the home link and a `.tabs` row; each tab is an `a` with an icon (`.ic`) and a name (`.lb`). The
place you're on is `class="on"` in the HTML.

```html
<nav class="dock" aria-label="Pages">
  <a class="home on" href="/" aria-label="Site name, home"><img src="/logo.svg" alt="" width="34" height="34"></a>
  <div class="tabs">
    <a href="#tour"><svg class="ic" ...></svg><span class="lb">Tour</span></a>
    <a href="#docs"><svg class="ic" ...></svg><span class="lb">Docs</span></a>
  </div>
</nav>
```

```js
const d = Alankara.dock(nav, { mode: "sections" | "pages", home: ".home", tabs: ".tabs a" });
d.setCurrent(el);   // the capsule travels to el (a tab, the home link, or null)
d.itemFor(path);    // the home link or tab for a path, for a router
d.refresh();        // measure again after the tabs change
```

- **One-page sites** (`mode: "sections"`): the section on screen is current, and the top of the page is Home. A
  click glides the page (slow in, slow out, paced by distance; your wheel, touch or keys stop it) while the capsule
  goes straight to the clicked tab, then the hash is set. `index.html#top` and `/` are the same page.
- **Multi-page sites** (`mode: "pages"`): your router calls `setCurrent()` when it changes page.
- **Home is a place:** arriving there the capsule fades out (three times quicker than it travels); leaving, it fades
  in on the way. Home's current look is its hover look, the lens's glass, and the logo is always round.
- **Reduced motion:** no lens, no travelling; the current tab is drawn near-white and clicks jump.
- **No script:** the tab marked `.on` is a near-white tab; Home marked `.on` wears its glass.

As an ES module: `import { dock } from "./assets/alankara/dock.mjs"`. Also on `Alankara`: `glide()` (the lens, for
your own button groups), `glideTo(y)` (the page glide), `stopGlide()`, `frame()`, `version`.

The next component is the portfolio's reach stack (round glass link buttons whose names open on hover); it will use
the same core (`components/core/core.js`) and the same API style.

## For AI agents

Agents get components three ways ([ADR 3](docs/adr/0003-agents-get-components-three-ways.md)):

- **Local MCP (stdio):** `alankara mcp`. Tools: `list_components`, `get_component(name, version?)` (the files,
  markup contract, usage, API, theming, accessibility and reduced-motion notes), `get_usage(name)` (the
  `alankara sync` command and the pinned-copy rule), `propose_component(...)` and `list_proposals`.
- **Static catalogue:** `https://alankara.theyashsawarkar.dev/components.json` and `/llms.txt`, generated from the
  same manifests (`components/*/component.toml`) the MCP reads.
- **Remote MCP (streamable HTTP):** the Cloudflare Worker in `worker/` (not deployed yet; see its README), reading
  the published `components.json`.

**Proposals** ([ADR 4](docs/adr/0004-uploads-are-proposals.md)): `propose_component` checks a component (a slug name,
size caps, no network fetches, no `eval`, rounded corners, reduced-motion support, no secrets or private data). Locally
it becomes a draft in `components/<name>/` (`status = "draft"`), smoke-tested in a headless browser, left out of
`dist/`, releases, the catalogue and the site. Remotely it becomes a draft pull request. Only you approve:
`alankara approve <name>`.

## Configuration

Theme the dock with custom properties on `nav.dock` (in your own stylesheet, loaded after `dock.css`):

| Property | Sets | Default |
|---|---|---|
| `--ak-curve` | every move and colour's curve | `cubic-bezier(.65,0,.35,1)` |
| `--ak-t` / `--ak-t-colour` | a move / a colour | `1s` / `.8s` |
| `--ak-ink` | the capsule, a hovered name | `#f4f4f2` |
| `--ak-ink-dim` | a tab at rest | `rgba(244,244,242,.72)` |
| `--ak-on-ink` | a name on the capsule | `#0b0b0d` |
| `--ak-lens` | the lens's tint, Home's glass | `#f4f4f2` |
| `--ak-surface`, `--ak-rim`, `--ak-blur`, `--ak-shadow` | the dock's glass | graphite glass |
| `--ak-size` / `--ak-logo` | a tab's height / the logo | `44px` / `34px` |
| `--ak-bottom` / `--ak-z` | its place | `18px` / `60` |

A site's own motion switch: `<html data-ak-motion="reduce">` stops every move, like the reader's setting.

## Development

```sh
bin/alankara build                       # dist/ from components/ (commit both)
python3 -m unittest discover -s tests    # the CLI, the MCP, proposals, the catalogue
node --test tests/worker.test.mjs        # the remote MCP's handler, GitHub mocked
python3 -m http.server 8811 &            # then, one browser at a time:
node tests/dock-check.cjs --browser chromium http://127.0.0.1:8811/demo/dock.html http://127.0.0.1:8811/demo/dock-pages.html
node tests/dock-check.cjs --browser firefox  http://127.0.0.1:8811/demo/dock.html http://127.0.0.1:8811/demo/dock-pages.html
node tests/gallery-check.cjs http://127.0.0.1:8811/docs/gallery.html
python3 scripts/build-site.py            # the site (docs/), after a release
```

WebKit (Safari) can't run under Playwright on Arch; run it in CI or the `mcr.microsoft.com/playwright` image.

Releasing: bump `VERSION` (`alankara/__init__.py`), add a `## vX.Y.Z` CHANGELOG section, `alankara build`, commit,
tag `vX.Y.Z`, rebuild the site. A component's own `[[changes]]` (its manifest) feed the gallery.

## License

[MIT](LICENSE)
