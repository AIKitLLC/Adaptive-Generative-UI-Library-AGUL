#!/usr/bin/env python3
"""Append the arcade-agent architecture report to the job summary.

Reads the JSON written by arcade-agent (arcade_analysis_results.json in the
workspace, or the path given as argv[1]) and writes a short Markdown summary
plus a one-line credit link to GITHUB_STEP_SUMMARY.

Doctrine P1-2 / V8 compliance:
- Never exits 0 silently pretending success when results are missing or invalid.
- Emits an explicit machine-parseable JSON status line (`ok` | `notRun` | `error`)
  to stdout and appends an explicit status notice to GITHUB_STEP_SUMMARY (when set).
- Exit codes: 0 = ok, 2 = notRun (results file missing), 1 = error (invalid JSON/schema).
  The workflow step in `.github/workflows/architecture.yml` uses `continue-on-error: true`
  so PRs remain report-only while accurately surfacing missing/broken runs.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

CREDIT = (
    '<sub>Architecture report by <a href="https://github.com/tuannx/arcade-agent-action">'
    "arcade-agent</a> \u00b7 deterministic architecture drift on every PR</sub>"
)


def candidate_paths() -> list[Path]:
    candidates: list[Path] = []
    if len(sys.argv) > 1 and sys.argv[1]:
        candidates.append(Path(sys.argv[1]))
    candidates.append(Path("arcade_analysis_results.json"))
    runner_temp = os.environ.get("RUNNER_TEMP")
    if runner_temp:
        candidates.append(Path(runner_temp) / "arcade-out" / "pkg.json")
    return candidates


def find_results() -> tuple[Path | None, list[str]]:
    candidates = candidate_paths()
    for c in candidates:
        if c.is_file():
            return c, [str(p) for p in candidates]
    return None, [str(p) for p in candidates]


def fmt(value) -> str:
    if isinstance(value, float):
        return f"{value:.3f}"
    return str(value)


def build(data: dict) -> tuple[list[str], int, int]:
    lines = ["### Architecture report", ""]
    comps = data.get("num_components", len(data.get("components") or []))
    ents = data.get("num_entities")
    edges = data.get("num_edges")
    smells = data.get("smells") or []
    rows = [("Status", "`ok`"), ("Components", comps)]
    if ents is not None:
        rows.append(("Entities", ents))
    if edges is not None:
        rows.append(("Edges", edges))
    metrics = data.get("metrics") or {}
    for key, val in metrics.items():
        if "rci" in key.lower():
            rows.append(("RCI (cohesive interactions)", fmt(val)))
            break
    rows.append(("Architectural smells", len(smells)))
    lines += ["| Metric | Value |", "| :-- | --: |"]
    lines += [f"| {k} | {v} |" for k, v in rows]
    if smells:
        lines += ["", "Smells:"]
        for s in smells[:5]:
            if isinstance(s, dict):
                kind = s.get("smell_type") or s.get("type") or "smell"
                sev = s.get("severity")
                affected = s.get("affected_components") or s.get("components") or []
                if isinstance(affected, list):
                    affected = ", ".join(
                        str(a.get("name", a)) if isinstance(a, dict) else str(a) for a in affected[:6]
                    )
                label = f"{kind}" + (f" ({sev})" if sev else "") + (f": {affected}" if affected else "")
            else:
                label = str(s)
            lines.append(f"- {label}")
        if len(smells) > 5:
            lines.append(f"- \u2026 and {len(smells) - 5} more")
    return lines, int(comps) if isinstance(comps, int) else 0, len(smells)


def write_summary(summary_path: str | None, lines: list[str]) -> None:
    if not summary_path:
        return
    with open(summary_path, "a", encoding="utf-8") as fh:
        fh.write("\n".join(lines + ["", CREDIT]) + "\n")


def main() -> int:
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    path, searched = find_results()
    if path is None:
        payload = {
            "status": "notRun",
            "reason": "arcade_analysis_results.json not found",
            "searched": searched,
        }
        print(json.dumps(payload))
        print("::warning::Architecture analysis results not found (status=notRun).")
        write_summary(
            summary,
            [
                "### Architecture report",
                "",
                "| Metric | Value |",
                "| :-- | --: |",
                "| Status | `notRun` (`arcade_analysis_results.json` not found) |",
            ],
        )
        return 2

    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            raise ValueError(f"Expected JSON object in {path.name}, got {type(raw).__name__}")
        lines, comps, smell_count = build(raw)
    except Exception as exc:
        payload = {
            "status": "error",
            "reason": str(exc),
            "path": path.name,
        }
        print(json.dumps(payload))
        print(f"::warning::Invalid architecture analysis results (status=error): {exc}")
        write_summary(
            summary,
            [
                "### Architecture report",
                "",
                "| Metric | Value |",
                "| :-- | --: |",
                f"| Status | `error` ({exc}) |",
            ],
        )
        return 1

    write_summary(summary, lines)
    print(
        json.dumps(
            {
                "status": "ok",
                "path": path.name,
                "components": comps,
                "smells": smell_count,
                "summaryWritten": bool(summary),
            }
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
