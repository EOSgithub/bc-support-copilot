"""python -m evalstats RUNS_DIR [--out FILE | --check FILE]"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .report import render
from .runs import load_dir


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="evalstats", description="Eval results with 95% intervals, as Markdown.")
    ap.add_argument("runs", type=Path, help="directory with <stem>.json and <stem>.judged.json pairs")
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--out", type=Path, help="write the report here instead of stdout")
    group.add_argument("--check", type=Path, help="exit 1 if this file differs from a fresh report (for CI)")
    args = ap.parse_args(argv)

    report = render(load_dir(args.runs), args.runs.as_posix())
    if args.check:
        if args.check.read_text(encoding="utf-8") != report:
            print(f"{args.check} is out of date: rerun with --out {args.check}", file=sys.stderr)
            return 1
        return 0
    if args.out:
        args.out.write_text(report, encoding="utf-8", newline="\n")
    else:
        sys.stdout.write(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
