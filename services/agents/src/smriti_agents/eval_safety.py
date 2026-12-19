"""Evaluation runner for safety classifier (SPEC R-7.7: recall >= 0.95, precision >= 0.80)."""

from __future__ import annotations

import json
from pathlib import Path

from smriti_agents.safety import classify_safety_rules
from smriti_agents.state import SEVERITY_RANK

DEFAULT_EVAL_PATH = Path(__file__).resolve().parents[4] / "data" / "evals" / "emergency_hi_en.jsonl"


def run_safety_eval(path: Path = DEFAULT_EVAL_PATH) -> dict[str, float | int]:
    tp = fp = fn = tn = 0
    lines = [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    for ln in lines:
        row = json.loads(ln)
        text = str(row["text"])
        expected_emergency = bool(row["is_emergency"])
        verdict = classify_safety_rules(text)
        pred_emergency = SEVERITY_RANK[verdict.severity] >= SEVERITY_RANK["S3"]

        if expected_emergency and pred_emergency:
            tp += 1
        elif not expected_emergency and pred_emergency:
            fp += 1
        elif expected_emergency and not pred_emergency:
            fn += 1
        else:
            tn += 1

    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    return {
        "total": len(lines),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "recall": round(recall, 4),
        "precision": round(precision, 4),
        "f1": round(f1, 4),
    }


if __name__ == "__main__":
    metrics = run_safety_eval()
    print(json.dumps(metrics, indent=2))
