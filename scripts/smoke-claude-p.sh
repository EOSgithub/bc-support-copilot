#!/usr/bin/env bash
# 5-minute check: does `claude -p` accept --mcp-config and --json-schema together?
# Uses your own Claude Code login (no --bare, no API key). Run from the repo root.
set -euo pipefail
tmp="$(mktemp -d)"
cat > "$tmp/mcp.json" <<'JSON'
{"mcpServers":{"everything":{"command":"npx","args":["-y","@modelcontextprotocol/server-everything"]}}}
JSON
schema='{"type":"object","properties":{"sum":{"type":"number"},"tool_used":{"type":"boolean"}},"required":["sum","tool_used"],"additionalProperties":false}'
time claude -p "Use the MCP tool from the 'everything' server that adds two numbers to compute 17+25. Report the sum and whether you used the tool." \
  --mcp-config "$tmp/mcp.json" --strict-mcp-config \
  --allowedTools "mcp__everything" \
  --output-format json --json-schema "$schema" --max-turns 5 | tee "$tmp/out.json"
echo
echo "Expected: structured_output = {\"sum\":42,\"tool_used\":true}, and num_turns > 1."
