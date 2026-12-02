#!/usr/bin/env bash
# Same check as smoke-claude-p.sh, with a lean setup to cut tokens per call:
# short custom system prompt, no built-in tools, no skills/commands, Sonnet, low effort.
# Compare usage.cache_creation_input_tokens and total_cost_usd with the default run (~30k, ~$0.26).
set -euo pipefail
tmp="$(mktemp -d)"
cat > "$tmp/mcp.json" <<'JSON'
{"mcpServers":{"everything":{"command":"npx","args":["-y","@modelcontextprotocol/server-everything"]}}}
JSON
schema='{"type":"object","properties":{"sum":{"type":"number"},"tool_used":{"type":"boolean"}},"required":["sum","tool_used"],"additionalProperties":false}'
time claude -p "Use the MCP tool from the 'everything' server that adds two numbers to compute 17+25. Report the sum and whether you used the tool." \
  --system-prompt "You answer using only the provided MCP tools. Be brief." \
  --tools "" --disable-slash-commands \
  --model sonnet --effort low \
  --mcp-config "$tmp/mcp.json" --strict-mcp-config \
  --allowedTools "mcp__everything" \
  --output-format json --json-schema "$schema" --max-turns 5 | tee "$tmp/out.json"
echo
echo "Expected: structured_output = {\"sum\":42,\"tool_used\":true}. Check cache_creation_input_tokens and total_cost_usd."
