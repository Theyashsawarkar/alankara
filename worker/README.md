# Alaṅkāra's remote MCP

A Cloudflare Worker that speaks MCP over streamable HTTP (`POST /mcp`, JSON-RPC 2.0, JSON answers, stateless), so
agents that can't run `alankara mcp` locally can still fetch components. It reads the published catalogue
(`https://alankara.theyashsawarkar.dev/components.json`) and each release's files, so it answers exactly as the local
server does (`../tests/worker.test.mjs` checks that). ADRs 3 and 4 have the why.

- **Public:** `list_components`, `get_component(name, version?)`, `get_usage(name)`.
- **With a token:** `propose_component(...)` checks the proposal against the catalogue's rules and opens a **draft
  pull request** on Theyashsawarkar/alankara. One a minute and five an hour per token (per Worker isolate), requests
  capped at 200 KB. Nothing is ever published by it: you review the pull request and run `alankara approve <name>`.

## Deploy (the user's call: it is public)

Not deployed yet. When you decide to:

1. Publish the site first (the Worker reads its `components.json`).
2. A GitHub token for proposals: a fine-grained personal access token limited to the one repository
   `Theyashsawarkar/alankara`, with **Contents: read and write** and **Pull requests: read and write**, nothing else.
3. Put the secrets in the Worker, never in the repository or `wrangler.toml`:

   ```sh
   cd worker
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN      # the token above
   npx wrangler secret put PROPOSE_TOKEN     # a long random string agents send as "Authorization: Bearer ..."
   npx wrangler deploy
   ```

   Without these two secrets the read tools work and `propose_component` says proposals are off.
4. Optional: serve it at `https://alankara-mcp.theyashsawarkar.dev` (uncomment `routes` in `wrangler.toml`), then set
   `REMOTE_LIVE = True` in `alankara/catalogue.py` and rebuild the site, so `llms.txt` stops saying "not deployed yet".

Try it:

```sh
curl -s https://alankara-mcp.theyashsawarkar.dev/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_components","arguments":{}}}'
```

An agent's MCP config: `{"type": "http", "url": "https://alankara-mcp.theyashsawarkar.dev/mcp"}`, with
`"headers": {"Authorization": "Bearer <PROPOSE_TOKEN>"}` only for agents allowed to propose.

## Test

```sh
node --test ../tests/worker.test.mjs      # the handler, with the site's files and GitHub's API mocked
npx wrangler dev                          # locally, against the published catalogue
```
