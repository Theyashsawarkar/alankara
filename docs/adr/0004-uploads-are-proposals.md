# 4. Uploads are proposals: drafts locally, pull requests remotely; only the user approves

**Status:** Accepted  
**Date:** 2026-12-19

## Context

The user wants agents to be able to add components through the MCP, not only fetch them. A component runs on every site that syncs it, so an upload that published itself could ship broken motion, a network call, or someone's private data to all of them.

## Decision

`propose_component` never publishes. Both servers check a proposal against the same rules (`PROPOSAL_RULES` in the catalogue, published in components.json): a slug name that isn't taken, size caps, no network fetches (`fetch`, XHR, sockets, imports, external URLs), no `eval` or code from strings, no square corners, reduced-motion support when anything moves, no secrets, emails or phone numbers. Then:

- **Locally**, it is written to `components/<name>/` with `status = "draft"` in its manifest, smoke-tested in a headless browser (loads, no console errors, works with reduced motion) and checked against the user's private patterns. A draft is left out of `dist/`, releases, the catalogue and the site. `list_proposals` shows drafts.
- **Remotely**, it needs a bearer token (the Worker's `PROPOSE_TOKEN` secret), is rate-limited (one a minute, five an hour per token) and size-capped, and becomes a draft pull request on the repository, opened with the Worker's `GITHUB_TOKEN` secret. The read tools stay public.

Only the user approves: `alankara approve <name>` (the CLI) takes a draft out of draft status; no MCP tool can. A remote proposal is merged by the user, then approved the same way.

## Consequences

- An agent can do the whole job of making a component, and the user keeps the last word on what ships.
- The rules are data, so the local and remote checks can't drift; a new rule is added once.
- Pattern checks are a filter, not a proof: the user still reads the code and runs the demo before approving.
