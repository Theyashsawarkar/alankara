# 3. Agents get components three ways: local MCP, static catalogue, remote MCP

**Status:** Accepted  
**Date:** 2026-12-19

## Context

The user wants any AI agent to fetch Alaṅkāra's components easily, so an agent building a site uses the real dock (its files, markup contract and rules) instead of guessing one. Agents run in different places: on this laptop with tools configured (vishvakarma gives MCP servers to every agent), elsewhere with only HTTPS, or elsewhere with MCP but no checkout.

## Decision

One source, three doors. Each component's manifest (`components/<name>/component.toml`) and the release tags are the only source; `alankara/catalogue.py` turns them into every answer.

- **Local MCP:** `alankara mcp`, stdio, standard library only (the same protocol handling as dhanvantari's). Tools: `list_components`, `get_component(name, version?)`, `get_usage(name)`, plus proposals (ADR 4).
- **Static catalogue:** the site's `components.json` (every component, its versions, file URLs and checksums, contract, usage, API, theming, accessibility, the proposal rules and the tool definitions) and `llms.txt`, written by the site builder from the same catalogue.
- **Remote MCP:** a Cloudflare Worker (`worker/`) speaking streamable HTTP, reading the published `components.json` and each release's files. Deploying it is the user's call: it is public.

## Consequences

- The three can't disagree: the Worker serves the catalogue's own tool definitions and texts, and a test compares its answers with the local server's.
- Everything an agent needs is in the tool results, so an agent never has to read the repository.
- The remote MCP is only as fresh as the published site; a release reaches it when the site is rebuilt and published.
