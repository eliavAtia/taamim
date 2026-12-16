"""Operating-point metrics for binary decisions on expected-trope attempts."""

import argparse
from pathlib import Path

from experiments.dba.benchmark import PASS
from experiments.dba.common import read_json, write_json
from .truncation import PHASE1, PHASE2


THRESHOLDS = tuple(range(70, 100))
TARGET_ACCEPTANCE = 0.95


def metrics(labels, decisions):
    pairs = list(zip(labels, decisions, strict=True))
    tp = sum(truth and accepted for truth, accepted in pairs)
    fp = sum(not truth and accepted for truth, accepted in pairs)
    positives = sum(truth for truth, _ in pairs)
    negatives = len(pairs) - positives
    fn = positives - tp
    tn = negatives - fp
    recall = tp / positives if positives else None
    far = fp / negatives if negatives else None
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "trueAcceptance": recall,
            "falseAcceptance": far, "falseRejection": 1 - recall if recall is not None else None,
            "precision": tp / (tp + fp) if tp + fp else None, "recall": recall,
            "f1": 2 * tp / (2 * tp + fp + fn) if tp + fp + fn else None,
            "balancedAccuracy": (recall + 1 - far) / 2 if positives and negatives else None}


def score_metrics(rows, scores, threshold):
    return metrics([row["actualTropeId"] == row["targetTropeId"] for row in rows],
                   [score >= threshold for score in scores])


def sweep(rows, scores, thresholds=THRESHOLDS):
    return [dict(score_metrics(rows, scores, threshold), threshold=threshold) for threshold in thresholds]


def operating_key(point, minimum=TARGET_ACCEPTANCE):
    """Meet the true acceptance floor first, then minimize accepted negative decisions."""
    recall = point["trueAcceptance"]
    far = point["falseAcceptance"]
    return (recall >= minimum, -far if recall >= minimum else recall,
            recall if recall >= minimum else -far)


def choose_threshold(rows, scores, minimum=TARGET_ACCEPTANCE):
    if not rows or len(rows) != len(scores):
        raise ValueError("Threshold selection requires paired labelled scores")
    return max(sweep(rows, scores), key=lambda point: (*operating_key(point, minimum), point["threshold"]))


def describe(rows, scores):
    distinct = sorted(set(scores), reverse=True)
    return {"thresholds": sweep(rows, scores), "curve": sweep(rows, scores, [max(distinct) + 1, *distinct])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE2)
    args = parser.parse_args()
    phase1 = read_json(args.input / "benchmark-test.json")
    rows = [row for row in phase1["rows"] if row["method"] == "single"]
    scores = [row["accuracyScore"] for row in rows]
    result = {"source": "known_phase1_test_descriptive_only", "productionThreshold": PASS,
              **describe(rows, scores), "byTrope": {}}
    for trope in phase1["baseline"]:
        group = [row for row in rows if row["targetTropeId"] == trope]
        result["byTrope"][trope] = describe(group, [row["accuracyScore"] for row in group])
    write_json(args.output / "baseline-thresholds.json", result)


if __name__ == "__main__":
    main()
