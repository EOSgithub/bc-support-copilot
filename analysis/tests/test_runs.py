import json
from pathlib import Path

import pytest

from evalstats.__main__ import main
from evalstats.runs import load, load_dir

FINAL = Path(__file__).resolve().parents[2] / "evals" / "final"
RUNS = FINAL / "runs"


def write_pair(directory: Path, stem: str, ids: list[str], judged_ids: list[str] | None = None) -> Path:
    run = {
        "split": "test", "backend": "local", "model": "m", "tools": True,
        "tickets": [
            {"id": i, "checks": {"used_db": None}, "result": {"latencyMs": 1000, "usage": {"inputTokens": 10}, "trace": []}}
            for i in ids
        ],
    }
    judged = {"judged": [{"id": i, "recall": 1.0, "contradicted": False} for i in (judged_ids or ids)]}
    (directory / f"{stem}.json").write_text(json.dumps(run), encoding="utf-8")
    (directory / f"{stem}.judged.json").write_text(json.dumps(judged), encoding="utf-8")
    return directory / f"{stem}.json"


def test_run_and_judge_must_cover_the_same_tickets(tmp_path):
    path = write_pair(tmp_path, "a", ["T01", "T02"], judged_ids=["T01"])
    with pytest.raises(ValueError, match="T02"):
        load(path)


def test_all_configurations_must_cover_the_same_tickets(tmp_path):
    write_pair(tmp_path, "a", ["T01", "T02"])
    write_pair(tmp_path, "b", ["T01"])
    with pytest.raises(ValueError, match="same test tickets"):
        load_dir(tmp_path)


def test_python_agrees_with_the_typescript_summaries():
    """Cross-check: the shares recomputed here must equal the ones evals/e2e.ts and evals/judge.ts wrote."""
    configs = load_dir(RUNS)
    assert len(configs) == 4
    for c in configs:
        summary = json.loads((RUNS / f"{c.stem}.json").read_text(encoding="utf-8"))["summary"]
        for key, ts_key in [("gold_doc_cited", "gold_doc_cited"), ("used_db", "used_db_when_needed")]:
            applicable = [t.checks[key] for t in c.tickets.values() if t.checks[key] is not None]
            assert len(applicable) == summary[ts_key]["n"], (c.stem, key)
            assert round(100 * sum(applicable) / len(applicable)) == summary[ts_key]["pct"], (c.stem, key)
        judged = json.loads((RUNS / f"{c.stem}.judged.json").read_text(encoding="utf-8"))["summary"]
        recall = sum(t.recall for t in c.tickets.values()) / len(c.tickets)
        assert round(recall, 2) == judged["key_fact_recall"], c.stem


@pytest.mark.parametrize("name", ["final", "skill"])
def test_committed_reports_are_up_to_date(monkeypatch, name):
    monkeypatch.chdir(FINAL.parents[1])  # the report names its source relative to the repository root
    assert main([f"evals/{name}/runs", "--check", f"evals/{name}/STATS.md"]) == 0
