"""Evaluate the immutable reference snapshot on verified independent recordings."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

from experiments.dba.benchmark import stats
from experiments.dba.common import read_json, sha256, write_json
from experiments.phase2.features import observe_match
from experiments.phase2.fit import classify
from experiments.phase2.metrics import metrics
from .collect import PHASE3
from .evaluate import timed_compare, timing
from .freeze import frozen_references, load_frozen
from .hybrid import apply_config, collect_features, prepare_reference
from .ingest import validated_performances


ROLES = ("valid_expected", "human_invalid", "wrong_trope")
HIGH_THRESHOLDS = (90, 95, 97, 98, 99)


def score_one(sample, *, references, shapes, configurations):
    actual, sid, contour = sample["tropeId"], sample["segmentId"], sample["contour"]
    shared = {}
    rows = []
    for name, config in configurations.items():
        method = config["referenceMethod"]
        targets = references[method] if sample["label"] == "valid" else {actual: references[method][actual]}
        for target, ref in targets.items():
            if (method, target) not in shared:
                observation = observe_match(contour, ref)
                shared[method, target] = observation.score["accuracyScore"], collect_features(observation, shapes[method][target]), observation.calls
            base, features, calls = shared[method, target]
            value = apply_config(base, features, config)
            role = "human_invalid" if sample["label"] == "invalid" else "valid_expected" if actual == target else "wrong_trope"
            rows.append({"configuration": name, "segmentId": sid, "actualTropeId": actual, "targetTropeId": target,
                         "category": sample["category"], "role": role, "productionScore": base, "score": value,
                         "passed": value >= config["threshold"], "fastDtwCalls": calls})
    return rows


def pair_metrics(positives, negatives, threshold=None):
    combined = positives + negatives
    predictions = [row["passed"] if threshold is None else row["score"] >= threshold for row in combined]
    return metrics([True] * len(positives) + [False] * len(negatives), predictions)


def curve(positives, negatives):
    values = sorted({row["score"] for row in positives + negatives}, reverse=True)
    if not values:
        return []
    return [dict(pair_metrics(positives, negatives, threshold), threshold=threshold)
            for threshold in [values[0] + 1, *values]]


def summarize_independent(rows, tropes):
    roles = {role: [row for row in rows if row["role"] == role] for role in ROLES}
    positive = roles["valid_expected"]
    others = roles["human_invalid"], roles["wrong_trope"]
    valid_pairs = positive + others[1]
    category_names = list(dict.fromkeys(row["category"] for row in positive + others[0]))
    categories = {}
    by_trope_category = {}
    for category in category_names:
        group = [row for row in positive + others[0] if row["category"] == category]
        categories[category] = {"accepted": sum(row["passed"] for row in group), "total": len(group),
                                "role": group[0]["role"], "scores": stats([row["score"] for row in group])}
        by_trope_category[category] = {trope: {"accepted": sum(row["passed"] for row in group if row["targetTropeId"] == trope),
                                             "total": sum(row["targetTropeId"] == trope for row in group)} for trope in tropes}
    return {"humanMistakes": pair_metrics(positive, others[0]), "wrongTrope": pair_metrics(positive, others[1]),
            "classification": classify(valid_pairs, [row["score"] for row in valid_pairs], tropes) if positive else None,
            "scoreDistributions": {key: stats([row["score"] for row in group]) for key, group in roles.items()},
            "byTrope": {trope: {name: pair_metrics([row for row in positive if row["targetTropeId"] == trope],
                                                   [row for row in group if row["targetTropeId"] == trope])
                               for name, group in zip(("humanMistakes", "wrongTrope"), others)} for trope in tropes},
            "byCategory": categories, "byCategoryAndTrope": by_trope_category,
            "highThresholds": {str(threshold): {name: pair_metrics(positive, group, threshold)
                                                for name, group in zip(("humanMistakes", "wrongTrope"), others)}
                               for threshold in HIGH_THRESHOLDS},
            "curves": {name: curve(positive, group) for name, group in zip(("humanMistakes", "wrongTrope"), others)},
            "fastDtwCalls": dict(Counter(str(row["fastDtwCalls"]) for row in rows))}


def render_report(result, path):
    def percent(value):
        return f"{value:.2%}" if value is not None else "—"

    lines = ["# תיקוף עצמאי של ניקוד טעמי המקרא", "",
             f"{result['evaluatedPerformances']} מתוך {result['expectedPerformances']} ביצועים מתוכננים. "
             f"מצב הנתונים `{result['datasetStatus']}`. התצורות והייחוסים הוקפאו לפני הייבוא.", "",
             "| תצורה | קבלה נכונה | קבלה שגויה · טעויות אנושיות | קבלה שגויה · טעם אחר | דחיית נכונים | סיווג | חציון במ״ש | P95 במ״ש |",
             "|---|---:|---:|---:|---:|---:|---:|---:|"]
    for name, group in result["summary"].items():
        human, wrong = group["humanMistakes"], group["wrongTrope"]
        ranking = group["classification"]
        elapsed = result["timings"][name]["all"]["elapsedMs"]
        summary = [name, percent(human["trueAcceptance"]), percent(human["falseAcceptance"]),
                   percent(wrong["falseAcceptance"]), percent(human["falseRejection"]),
                   percent(ranking["accuracy"] if ranking else None), f"{elapsed['median']:.1f}", f"{elapsed['p95']:.1f}"]
        lines.append("| " + " | ".join(summary) + " |")
    lines.extend(["", "## ספים גבוהים", "", "התאים מציגים קבלות שגויות מתוך כל הדוגמאות השליליות בסוג המתאים.", "",
                  "| תצורה | סף | טעויות אנושיות | טעם אחר |", "|---|---:|---:|---:|"])
    for name, group in result["summary"].items():
        for threshold, families in group["highThresholds"].items():
            counts = [f"{item['fp']}/{item['fp'] + item['tn']}" for item in families.values()]
            lines.append("| " + " | ".join([name, threshold, *counts]) + " |")
    lines.extend(["", "## פירוט לפי טעם וקטגוריה", "",
                  "| תצורה | טעם | קטגוריה | עברו / סה״כ |", "|---|---|---|---:|"])
    for name, group in result["summary"].items():
        for category, by_trope in group["byCategoryAndTrope"].items():
            for trope, count in by_trope.items():
                if count["total"]:
                    lines.append(f"| {name} | {trope} | {category} | {count['accepted']}/{count['total']} |")
    lines.extend(["", "טעויות אנושיות הגיעו מהקבצים שסומנו כשגויים. בדיקת טעם אחר השוותה ביצוע תקין לארבעת הטעמים האחרים. הסיווג מחושב על הביצועים התקינים.",
                  "", "[תוצאות גולמיות](benchmark.json) · [ROC ו־Precision–Recall](plots/roc-pr.png) · [מטריצות בלבול](plots/confusion.png) · [התפלגות ציונים](plots/scores.png)"])
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frozen", type=Path, default=PHASE3 / "frozen.json")
    parser.add_argument("--input", type=Path, default=PHASE3 / "independent")
    parser.add_argument("--workers", type=int, default=5)
    parser.add_argument("--configuration", action="append", help="Optional additional names already present in the frozen bundle")
    args = parser.parse_args()
    freeze = load_frozen(args.frozen)
    segmentation = args.input / "independent-segmentation.json"
    if not segmentation.is_file():
        parser.exit(2, "Independent recordings are pending. Run ingest prepare after adding the recordings.\n")
    report = read_json(segmentation)
    if report["status"] not in ("ready", "ready_partial"):
        parser.exit(2, f"Independent benchmark pending: {report['status']}. See {segmentation}.\n")
    items = validated_performances(report, args.frozen)
    tropes = freeze["tropeIds"]
    names = list(dict.fromkeys(freeze["independentConfigurations"] + (args.configuration or [])))
    configs = {key: freeze["configurations"][key] for key in names}
    refs = frozen_references(freeze)
    shapes = {method: {trope: prepare_reference(ref) for trope, ref in targets.items()} for method, targets in refs.items()}
    score = partial(score_one, references=refs, shapes=shapes, configurations=configs)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        rows = [row for group in pool.map(score, items) for row in group]
    expected = {(row["configuration"], row["segmentId"]): row for row in rows if row["role"] != "wrong_trope"}
    summary = {name: summarize_independent([row for row in rows if row["configuration"] == name], tropes) for name in names}
    timed = {name: [] for name in names}
    first, trope = items[0], items[0]["tropeId"]
    timed_compare(first["contour"], refs["single"][trope], shapes["single"][trope], configs["A"])
    for index, take in enumerate(items):
        sid, trope = take["segmentId"], take["tropeId"]
        offset = index % len(names)
        for name in names[offset:] + names[:offset]:
            conf = configs[name]
            method = conf["referenceMethod"]
            value, decision, elapsed = timed_compare(take["contour"], refs[method][trope], shapes[method][trope], conf)
            if value != expected[name, sid]["score"] or decision != expected[name, sid]["passed"]:
                raise ValueError(f"Timed comparison disagrees for {name}, {sid}")
            timed[name].append(dict(elapsed, label=take["label"], tropeId=trope, segmentId=sid))
        if (index + 1) % 20 == 0 or index + 1 == len(items):
            print(f"Profiled {index + 1}/{len(items)} independent performances", flush=True)
    result = {"frozenSha256": sha256(args.frozen), "segmentationSha256": sha256(segmentation),
              "datasetStatus": report["status"], "expectedPerformances": report["expectedPerformances"],
              "evaluatedPerformances": len(items), "tropeIds": tropes, "summary": summary, "rows": rows, "timingRows": timed,
              "timings": {name: {"all": timing(group), **{label: timing([r for r in group if r["label"] == label])
                                                        for label in ("valid", "invalid")},
                                 "byTrope": {trope: timing([r for r in group if r["tropeId"] == trope]) for trope in tropes}}
                          for name, group in timed.items()}}
    write_json(args.input / "benchmark.json", result)
    from .plots import independent_plots
    independent_plots(result, args.input / "plots")
    render_report(result, args.input / "REPORT.md")


if __name__ == "__main__":
    main()
