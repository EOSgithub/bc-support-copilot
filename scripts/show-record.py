"""Pretty-print the record the n8n workflow returns (used by scripts/demo.sh)."""
import json
import re
import sys
import textwrap

B, D, G, Y, C, R = "\033[1m", "\033[2m", "\033[32m", "\033[33m", "\033[36m", "\033[0m"
W = 104


def wrap(text: str, indent: str = "  ") -> str:
    lines = []
    for para in text.splitlines():
        lines += textwrap.wrap(para, W, initial_indent=indent, subsequent_indent=indent + "   ") or [""]
    return "\n".join(lines)


rec = json.load(sys.stdin)
a = rec.get("answer") or {}
human = rec["status"] == "needs-human"
tools = rec.get("tools_used", [])
print(f"{D}{len(tools)} tool calls: {', '.join(dict.fromkeys(tools))} | {rec.get('latency_ms', 0) / 1000:.0f} s | {rec.get('backend')} {rec.get('model')}{R}")
print(f"{B}Status:{R} {Y if human else G}{rec['status']}{R}" + (f"  {D}({'; '.join(r[:90] for r in rec['reasons'])}){R}" if human else ""))
if not a:
    sys.exit()
print(f"{B}Summary:{R}\n{wrap(a['summary'])}")
steps = re.sub(r"\s(?=\d+\.\s)", "\n", a["solution"].replace("**", "")).strip().splitlines()
print(f"{B}Solution:{R}\n{wrap(chr(10).join(steps[:6]))}" + (f"\n  {D}... ({len(steps) - 6} more lines){R}" if len(steps) > 6 else ""))
for s in a.get("db_checks", []):
    print(f"{C}DB check:{R} {s['check'][:95]}\n  {D}-> {s['finding'][:95]}{R}")
for c in a.get("conflicts", []):
    print(f"{C}Conflict:{R} {', '.join(c['entries'])}: {c['resolution'][:90]}")
print(f"{C}Sources:{R} {', '.join(s['doc_id'] for s in a.get('sources', [])) or 'none found'}")
print(f"{D}confidence: {a.get('confidence')} | escalate: {a.get('escalate')}{R}")
