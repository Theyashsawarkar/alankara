# 2. Sites keep pinned copies, not a CDN

**Status:** Accepted  
**Date:** 2026-12-19

## Context

A component library can reach its sites by a CDN link (`<script src="https://.../latest/dock.js">`), a package manager, or a copy in each site. A CDN link changes every site at once, untested, the moment we publish, and a site breaks when the CDN is slow or down; a package manager needs a build step most of our sites don't have. The user decided: a pinned copy in each site, which a command copies in and CI checks.

## Decision

Releases are git tags (`vX.Y.Z`). `alankara sync <site> [--to assets/alankara] [--version vX.Y.Z]` copies that release's `dist/` files into the site, with a stamp, `alankara.json`: the version and each file's sha256. `alankara sync <site> --check` exits 1 unless the stamp names a released version and every file matches it byte for byte; it reads the release from the local tags, or from the site's published `vX.Y.Z/alankara.json` when the library isn't checked out (a site's CI). The copy is never edited: change the library, release, sync again.

## Consequences

- A site changes only when someone syncs it, so each one is moved, previewed and approved one at a time.
- Sites can be on different versions; the stamp says which.
- An edited copy fails CI instead of drifting quietly.
- The Vayu kit (`~/dotfiles/assets/alankara/`) is itself a pinned copy that every tool site's builder copies along.
