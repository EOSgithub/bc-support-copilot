#!/usr/bin/env bash
# Live demo: send tickets to the n8n webhook and show what comes back.
# Needs: docker compose up -d, npm run serve, npm run n8n:import.
# Usage: bash scripts/demo.sh [ticket text ...]   (default: two sample tickets)
set -euo pipefail
cd "$(dirname "$0")/.."
WEBHOOK="${WEBHOOK:-http://127.0.0.1:5678/webhook/ticket}"
B=$'\e[1m'; D=$'\e[2m'; C=$'\e[36m'; R=$'\e[0m'

type_out() { # print like someone typing
  local s="$1"; for ((i = 0; i < ${#s}; i++)); do printf '%s' "${s:i:1}"; sleep 0.012; done; echo
}

ask() {
  local text="$1"
  echo; printf '%s' "${B}Ticket:${R} "; type_out "$text"
  echo "${D}POST $WEBHOOK  (n8n -> agent service -> MCP tools)${R}"
  echo "${D}agent working...${R}"
  python -c 'import json,sys; print(json.dumps({"text": sys.argv[1]}))' "$text" \
    | curl -s -m 300 -X POST "$WEBHOOK" -H 'content-type: application/json' --data-binary @- \
    | python -X utf8 scripts/show-record.py
}

if [ $# -gt 0 ]; then
  for t in "$@"; do ask "$t"; done
else
  ask "Customer 30000 placed a new order but the system won't let us create a shipment for them. Their old shipments can still be invoiced though. Why?"
  sleep 4
  ask "Un cliente usa un'estensione personalizzata 'Fleet Rental' e la pagina FR-Booking dà l'errore FR-0042 quando si conferma una prenotazione. Cosa significa?"
  sleep 3
fi
echo; echo "${C}n8n wrote one line per ticket:${R}"
wc -l n8n/results/*.jsonl | sed '$d'
sleep 6
