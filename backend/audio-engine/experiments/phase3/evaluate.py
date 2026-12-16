"""Compare frozen phase 3 candidates on the already examined development benchmark."""

import argparse
from pathlib import Path
from time import perf_counter_ns
from unittest.mock import patch

import numpy as np

from dsp import dtw_matcher
from experiments.dba.benchmark import stats
from experiments.dba.common import read_json, sha256, valid_segments, write_json
from experiments.phase2.fit import classify
from experiments.phase2.metrics import describe, metrics
from experiments.phase2.truncation import CUTS, PHASE1, PHASE2
from .collect import PHASE3
from .freeze import frozen_references, load_frozen
from .hybrid import apply_config, compare, prepare_reference


def timed_compare(contour, reference, prepared, config):
    matcher_ms = 0.0
    production = dtw_matcher.match_pitch_contours

    def time_matcher(*args, **kwargs):
        nonlocal matcher_ms
        start = perf_counter_ns()
        result = production(*args, **kwargs)
        matcher_ms += (perf_counter_ns() - start) / 1e6
        return result

    with patch.object(dtw_matcher, "match_pitch_contours", time_matcher):
        start = perf_counter_ns()
        score = compare(contour, reference, prepared, config)
        passed = score >= config["threshold"]
        elapsed = (perf_counter_ns() - start) / 1e6
    return score, passed, {"elapsedMs": elapsed, "matcherMs": matcher_ms, "experimentalMs": elapsed - matcher_ms}


def timing(rows):
    return {key: stats([row[key] for row in rows]) for key in ("elapsedMs", "matcherMs", "experimentalMs")}


def summarize_development(rows, config, tropes, fast):
    method = config["referenceMethod"]
    threshold = config["threshold"]
    complete = [row for row in rows if row["method"] == method and row["variant"] == "complete"]
    incomplete = [row for row in rows if row["method"] == method and row["variant"] != "complete"]
    scores = [apply_config(row["accuracyScore"], row["features"], config) for row in complete]
    passed = [score >= threshold for score in scores]
    expected = [row["actualTropeId"] == row["targetTropeId"] for row in complete]
    true_fast = [value for row, value, truth in zip(complete, passed, expected) if truth and row["segmentId"] in fast]
    cuts = {}
    for key in CUTS:
        accepted = [apply_config(row["accuracyScore"], row["features"], config) >= threshold
                    for row in incomplete if row["variant"] == key]
        cuts[key] = {"accepted": sum(accepted), "total": len(accepted)}
    groups = {}
    for trope in tropes:
        take = [(truth, decision) for row, truth, decision in zip(complete, expected, passed) if row["targetTropeId"] == trope]
        groups[trope] = metrics([truth for truth, _ in take], [decision for _, decision in take])
    return {**metrics(expected, passed), "classification": classify(complete, scores, tropes), "byTrope": groups,
            "incomplete": cuts, "fastComplete": {"accepted": sum(true_fast), "total": len(true_fast)},
            "thresholdAnalysis": describe(complete, scores),
            "scoreRows": [{"segmentId": row["segmentId"], "targetTropeId": row["targetTropeId"],
                           "actualTropeId": row["actualTropeId"], "score": score, "passed": decision}
                          for row, score, decision in zip(complete, scores, passed)]}


def profile(examples, refs, configs, recorded, report_names):
    shapes = {method: {trope: prepare_reference(reference) for trope, reference in targets.items()}
              for method, targets in refs.items()}
    trope_ids = list(refs["single"])
    samples = set()
    for trope in trope_ids:
        group = [row["segmentId"] for row in examples if row["tropeId"] == trope]
        samples.update(group[index] for index in np.linspace(0, len(group) - 1, min(3, len(group)), dtype=int))
    rows = []
    names = list(configs)
    first = examples[0]
    warm = first["tropeId"]
    timed_compare(first["contour"], refs["single"][warm], shapes["single"][warm], configs["A"])
    for index, example in enumerate(examples):
        trope, sid = example["tropeId"], example["segmentId"]
        offset = index % len(names)
        for name in names[offset:] + names[:offset]:
            if sid not in samples and name not in report_names:
                continue
            config = configs[name]
            method = config["referenceMethod"]
            score, decision, times = timed_compare(example["contour"], refs[method][trope], shapes[method][trope], config)
            expected = recorded[name][sid]
            if score != expected["score"] or decision != expected["passed"]:
                raise ValueError(f"Serial profile disagrees with recorded result for {name}, {sid}")
            rows.append({"configuration": name, "segmentId": sid, "tropeId": trope, "commonSample": sid in samples, **times})
        if (index + 1) % 10 == 0 or index + 1 == len(examples):
            print(f"Profiled {index + 1}/{len(examples)} performances", flush=True)
    return {"rows": rows, "fullOrSample": {name: timing([row for row in rows if row["configuration"] == name]) for name in names},
            "commonSample": {name: timing([row for row in rows if row["configuration"] == name and row["commonSample"]])
                             for name in names}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--previous", type=Path, default=PHASE2)
    parser.add_argument("--output", type=Path, default=PHASE3)
    args = parser.parse_args()
    frozen_path = args.output / "frozen.json"
    frozen = load_frozen(frozen_path)
    cv_path = args.output / "pairs-cv.json"
    cv = read_json(cv_path)
    exploratory = read_json(args.output / "pairs-exploratory.json")
    segmentation = args.input / "segmentation.json"
    if (frozen["development"]["cvSha256"] != sha256(cv_path) or exploratory["frozenSha256"] != sha256(frozen_path)
            or any(src["segmentationSha256"] != sha256(segmentation) for src in (cv, exploratory))):
        raise ValueError("Experimental outputs must match the frozen references and segmentation")
    report = read_json(segmentation)
    train, test = valid_segments(report, "train"), valid_segments(report, "test")
    tropes = frozen["tropeIds"]
    medians = {k: np.median([row["voicedFrameCount"] for row in train if row["tropeId"] == k]) for k in tropes}
    fast = {row["segmentId"] for row in train + test if row["voicedFrameCount"] < .75 * medians[row["tropeId"]]}
    configs = frozen["configurations"]
    previous = read_json(args.previous / "results.json")["exploratory"]
    results = {"frozenSha256": sha256(frozen_path), "exploratory": {}, "cv": {}, "configurations": configs}
    for name, config in configs.items():
        group = summarize_development(exploratory["rows"], config, tropes, fast)
        if name in ("A", "I", "J", "K") and group["scoreRows"] != previous[name]["scoreRows"]:
            raise ValueError(f"Phase 2 configuration {name} failed exact reproduction")
        results["exploratory"][name] = group
        if config["referenceMethod"] == "single":
            results["cv"][name] = summarize_development(cv["rows"], config, tropes, fast)
        print(f"{name}: CAR {group['trueAcceptance']:.1%} FAR {group['falseAcceptance']:.1%} "
              f"top-1 {group['classification']['accuracy']:.1%}", flush=True)
    write_json(args.output / "results.json", results)
    recorded = {name: {row["segmentId"]: row for row in summary["scoreRows"]
                       if row["actualTropeId"] == row["targetTropeId"]}
                for name, summary in results["exploratory"].items()}
    write_json(args.output / "timings.json", profile(test, frozen_references(frozen), configs, recorded,
                                                     set(frozen["independentConfigurations"])))


if __name__ == "__main__":
    main()
