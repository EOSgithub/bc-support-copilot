"""Load eval runs written by the TypeScript harness (evals/e2e.ts and evals/judge.ts).

One configuration = two files with the same stem:
- <stem>.json          the run: metadata and, per ticket, the code checks (evals/checks.ts) and the agent result;
- <stem>.judged.json   the judge's verdicts: per ticket, key-fact recall and whether a fact was contradicted.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Ticket:
    id: str
    recall: float  # share of key facts present (partial = 0.5), from the judge
    contradicted: bool
    checks: dict[str, bool | int | None]  # from evals/checks.ts; None = check not applicable to this ticket
    latency_s: float


@dataclass(frozen=True)
class Config:
    stem: str
    split: str
    backend: str
    model: str
    tools: bool
    tickets: dict[str, Ticket]

    @property
    def label(self) -> str:
        name = "Claude Sonnet" if self.backend == "claude-code" else f"Local {self.model}"
        return f"{name} {'+ tools' if self.tools else 'no tools'}"


def load(run_path: Path) -> Config:
    run_path = Path(run_path)
    judged_path = run_path.with_name(run_path.name.removesuffix(".json") + ".judged.json")
    run = json.loads(run_path.read_text(encoding="utf-8"))
    judged = {j["id"]: j for j in json.loads(judged_path.read_text(encoding="utf-8"))["judged"]}

    run_ids = {t["id"] for t in run["tickets"]}
    if run_ids != judged.keys():
        missing = sorted(run_ids ^ judged.keys())
        raise ValueError(f"{run_path.name}: run and judge disagree on the tickets: {missing}")

    tickets = {
        t["id"]: Ticket(
            id=t["id"],
            recall=float(judged[t["id"]]["recall"]),
            contradicted=bool(judged[t["id"]]["contradicted"]),
            checks=t["checks"],
            latency_s=t["result"]["latencyMs"] / 1000,
        )
        for t in run["tickets"]
    }
    return Config(run_path.stem, run["split"], run["backend"], run["model"], bool(run["tools"]), tickets)


def load_dir(directory: Path) -> list[Config]:
    """Every configuration in a directory, sorted by file name. All must cover the same tickets of one split."""
    configs = [load(p) for p in sorted(Path(directory).glob("*.json")) if not p.name.endswith(".judged.json")]
    if not configs:
        raise ValueError(f"no runs in {directory}")
    first = configs[0]
    for c in configs[1:]:
        if c.split != first.split or c.tickets.keys() != first.tickets.keys():
            raise ValueError(f"{c.stem} does not cover the same {first.split} tickets as {first.stem}")
    return configs
