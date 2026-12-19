# 1. Components are framework-free

**Status:** Accepted  
**Date:** 2026-12-19

## Context

Our sites are built every way there is: the Vayu tool sites are static pages from one Python builder, the portfolio is plain HTML with ES modules and its own router, the blog is static, Sambandh and ApplyJobsForMe are apps. The dock was copied by hand into each, and the copies drifted: the kit's dock felt jerky beside the portfolio's, and fixing one never fixed the others. A React (or any framework) component would fit only the sites that use that framework, and would bring a build step and a dependency tree to sites that have neither.

## Decision

A component is plain JavaScript and CSS with no dependencies: one JS file that runs as a plain `<script>` and also inside an ES module (it fills `globalThis.Alankara` and never uses `export`; `<name>.mjs` is a three-line door for `import`), and one CSS file themed by `--ak-*` custom properties. What components share (the gliding lens, the page glide, the frame clock) lives in `components/core/core.js`, which the build puts in front of each component's file, guarded so it runs once however many components a page loads. Markup is a documented contract, not generated: the site writes the HTML (so it's right before any script runs, and without one), the script adds only what moves.

## Consequences

- Any site can use a component: a `<link>`, a `<script>` and a call. No build step in the site, no framework lock-in.
- The markup contract is the API's other half; it is written down per component (component.toml) and checked by the browser tests.
- Framework apps wrap the call in their own lifecycle (mount once, `setCurrent` from their router).
- Each component's dist file carries the core (a few KB); a page loading two components loads it twice but runs it once.
