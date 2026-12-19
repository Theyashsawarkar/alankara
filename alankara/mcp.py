"""`alankara mcp`: an MCP server on stdio (JSON-RPC 2.0, one message per line) so any AI agent can fetch Alaṅkāra's
components: list_components, get_component and get_usage. It reads this checkout (components/, the release tags),
the same source as the site's components.json, which the remote MCP (worker/) reads."""
import json
import logging
import sys

from . import VERSION
from . import catalogue as C

log = logging.getLogger("alankara")
PROTOCOL = "2025-06-18"

INSTRUCTIONS = C.INSTRUCTIONS + (" To add a component, call propose_component: it becomes a draft the user reviews "
                                 "and approves; it is never published by a tool.")
TOOLS = C.TOOLS + [C.PROPOSE_TOOL, C.LIST_PROPOSALS_TOOL]

def text_result(data, error=False):
    return {"content": [{"type": "text", "text": data if isinstance(data, str) else json.dumps(data, indent=1, ensure_ascii=False)}],
            "isError": error}


def call(name, args, root=C.ROOT):
    if name not in {t["name"] for t in TOOLS}:
        return None
    if name == "propose_component":
        from . import proposals
        res = proposals.propose(args, root)
        return text_result(res, not res["accepted"])
    if name == "list_proposals":
        from . import proposals
        return text_result(proposals.drafts(root))
    cat = C.components_json(root)
    if name == "list_components":
        return text_result(C.tool_list(cat))
    e = next((x for x in cat["components"] if x["name"] == args.get("name")), None)
    if e is None:
        return text_result(f"No component {args.get('name')!r}. Components: "
                           + ", ".join(x["name"] for x in cat["components"]), True)
    if name == "get_usage":
        return text_result(e["get_usage"])
    try:
        version, files, rel = C.current(e["name"], args.get("version"), root)
    except KeyError as err:
        return text_result(str(err.args[0]), True)
    return text_result(C.tool_component(cat, e, version, files, rel))


def serve(inp=sys.stdin, out=sys.stdout, root=C.ROOT):
    def reply(mid, result=None, error=None):
        msg = {"jsonrpc": "2.0", "id": mid}
        msg.update({"error": error} if error else {"result": result})
        out.write(json.dumps(msg, ensure_ascii=False) + "\n")
        out.flush()

    for line in inp:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except ValueError:
            reply(None, error={"code": -32700, "message": "parse error"})
            continue
        mid, method, params = req.get("id"), req.get("method", ""), req.get("params") or {}
        if mid is None:
            continue   # a notification (notifications/initialized...): nothing to answer
        if method == "initialize":
            reply(mid, {"protocolVersion": params.get("protocolVersion", PROTOCOL), "capabilities": {"tools": {}},
                        "serverInfo": {"name": "alankara", "version": VERSION}, "instructions": INSTRUCTIONS})
        elif method == "ping":
            reply(mid, {})
        elif method == "tools/list":
            reply(mid, {"tools": TOOLS})
        elif method == "tools/call":
            try:
                res = call(params.get("name"), params.get("arguments") or {}, root)
            except Exception as e:   # noqa: BLE001 (a tool error is the agent's to see, not a dead server)
                log.exception("mcp %s failed", params.get("name"))
                res = text_result(f"{type(e).__name__}: {e}", True)
            if res is None:
                reply(mid, error={"code": -32602, "message": f"unknown tool {params.get('name')!r}"})
            else:
                reply(mid, res)
        else:
            reply(mid, error={"code": -32601, "message": f"unknown method {method!r}"})
    return 0
