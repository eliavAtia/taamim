"""Summarize frozen configurations and time expected-trope comparisons serially."""

import argparse
from collections import Counter
from pathlib import Path
from time import perf_counter_ns

import numpy as np

from dsp.dtw_matcher import match_pitch_contours
from experiments.dba.benchmark import stats
from experiments.dba.common import read_json, sha256, valid_segments, write_json
from .collect import held_out_references
from .features import alignment_features, experimental_score, observe_match, reference_features
from .fit import classify, score_row, threshold_for
from .metrics import describe, metrics
from .truncation import CUTS, PHASE1, PHASE2


def summarize(rows, configuration, tropes, fast_ids):
    chosen = [row for row in rows if row["method"] == configuration["referenceMethod"]]
    complete = [row for row in chosen if row["variant"] == "complete"]
    if not complete:
        return None
    scores = [score_row(row, configuration) for row in complete]
    decisions = [score >= threshold_for(configuration, row["targetTropeId"]) for row, score in zip(complete, scores)]
    labels = [row["actualTropeId"] == row["targetTropeId"] for row in complete]
    incomplete = [row for row in chosen if row["variant"] != "complete"]

    def incomplete_metrics(group):
        counts = Counter(row["variant"] for row in group)
        passed = Counter(row["variant"] for row in group
                         if score_row(row, configuration) >= threshold_for(configuration, row["targetTropeId"]))
        return {kind: {"accepted": passed[kind], "total": counts[kind],
                       "rejected": counts[kind] - passed[kind]} for kind in CUTS}

    by_trope = {}
    for trope in tropes:
        indices = [i for i, row in enumerate(complete) if row["targetTropeId"] == trope]
        fast = [i for i in indices if labels[i] and complete[i]["segmentId"] in fast_ids]
        by_trope[trope] = {
            **metrics([labels[i] for i in indices], [decisions[i] for i in indices]),
            "threshold": threshold_for(configuration, trope),
            "fastComplete": {"accepted": sum(decisions[i] for i in fast), "total": len(fast)},
            "incomplete": incomplete_metrics([row for row in incomplete if row["targetTropeId"] == trope]),
        }
    curves = describe(complete, scores)
    recall = np.asarray([point["recall"] for point in curves["curve"]])
    fars = np.asarray([point["falseAcceptance"] for point in curves["curve"]])
    precision = np.asarray([point["precision"] if point["precision"] is not None else 1 for point in curves["curve"]])
    all_fast = [i for i, row in enumerate(complete) if labels[i] and row["segmentId"] in fast_ids]
    return {
        **metrics(labels, decisions), "classification": classify(complete, scores, tropes), "byTrope": by_trope,
        "thresholdAnalysis": curves, "rocAuc": float(np.sum(np.diff(fars) * (recall[1:] + recall[:-1]) / 2)),
        "averagePrecision": float(np.dot(np.diff(recall), precision[1:])),
        "fastComplete": {"accepted": sum(decisions[i] for i in all_fast), "total": len(all_fast)},
        "incomplete": incomplete_metrics(incomplete), "fastDtwCalls": dict(Counter(row["fastDtwCalls"] for row in complete)),
        "scoreRows": [{"segmentId": row["segmentId"], "actualTropeId": row["actualTropeId"],
                       "targetTropeId": row["targetTropeId"], "score": score, "passed": passed}
                      for row, score, passed in zip(complete, scores, decisions)],
    }


def timing_sample(examples, refs, configs, exploratory):
    """Compare each complete performance to its actual target only, with references precomputed."""
    expected = {(row["segmentId"], row["method"]): row for row in exploratory
                if row["actualTropeId"] == row["targetTropeId"] and row["variant"] == "complete"}
    shapes = {method: {trope: reference_features(ref) for trope, ref in group.items()}
              for method, group in refs.items()}
    order = list(configs)
    timings = []
    for index, example in enumerate(examples):
        offset = index % len(order)
        trope, segment, contour = example["tropeId"], example["segmentId"], example["contour"]
        for name in order[offset:] + order[:offset]:
            config = configs[name]
            weights, method = config["weights"], config["referenceMethod"]
            ref = refs[method][trope]
            cutoff = threshold_for(config, trope)
            started = perf_counter_ns()
            if weights:
                observation = observe_match(contour, ref)
                penalties = alignment_features(observation.alignment, shapes[method][trope], tuple(weights))
                score = experimental_score(observation.score["accuracyScore"], penalties, weights)
            else:
                score = match_pitch_contours(contour["points"], ref.points, contour["tonicF0Hz"], ref.tonic,
                                             pass_threshold=cutoff)["accuracyScore"]
            decision = score >= cutoff
            elapsed = (perf_counter_ns() - started) / 1e6
            recorded = score_row(expected[(segment, method)], config)
            if score != recorded or decision != (recorded >= cutoff):
                raise ValueError(f"Serial {name} result disagrees with exploratory score for {segment}")
            timings.append({"configuration": name, "segmentId": segment, "tropeId": trope, "elapsedMs": elapsed})
        if (index + 1) % 10 == 0 or index + 1 == len(examples):
            print(f"Serial expected-trope timings: {index + 1}/{len(examples)}", flush=True)
    return timings


def check_phase1(baseline, exploratory):
    expected = {(row["segmentId"], row["targetTropeId"]): row for row in baseline["rows"] if row["method"] == "single"}
    actual = {(row["segmentId"], row["targetTropeId"]): row for row in exploratory
              if row["variant"] == "complete" and row["method"] == "single"}
    fields = ("accuracyScore", "pitchAccuracy", "timingAccuracy", "dtwDistance", "isPassed", "feedbackHebrew")
    if expected.keys() != actual.keys() or any(row[field] != actual[key][field] for key, row in expected.items() for field in fields):
        raise ValueError("Configuration A did not reproduce phase 1 single-reference scoring")
    return len(expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE2)
    args = parser.parse_args()
    segmentation = args.input / "segmentation.json"
    dataset = read_json(segmentation)
    fingerprint = sha256(segmentation)
    frozen_path = args.output / "configuration.json"
    frozen = read_json(frozen_path)
    cv_path = args.output / "features-cv.json"
    cv = read_json(cv_path)
    exploratory = read_json(args.output / "features-exploratory.json")
    if (frozen["crossValidationSha256"] != sha256(cv_path) or exploratory["configurationSha256"] != sha256(frozen_path)
            or any(run["segmentationSha256"] != fingerprint for run in (frozen, cv, exploratory))
            or any(run["productionSnapshotSha256"] != sha256(args.input / "production.json") for run in (cv, exploratory))):
        raise ValueError("Mismatched provenance for the frozen experiment")
    phase1 = read_json(args.input / "benchmark-test.json")
    checked = check_phase1(phase1, exploratory["rows"])
    tropes = list(dataset["manifest"]["tropeIds"].values())
    training = valid_segments(dataset, "train")
    examples = valid_segments(dataset, "test")
    train_lengths = {trope: np.median([row["voicedFrameCount"] for row in training if row["tropeId"] == trope])
                     for trope in tropes}
    fast_ids = {row["segmentId"] for row in [*training, *examples]
                if row["voicedFrameCount"] < 0.75 * train_lengths[row["tropeId"]]}
    configs = frozen["configurations"]
    result = {"phase1PairsReproduced": checked, "configurations": configs, "cv": {}, "exploratory": {}}
    for name, config in configs.items():
        for stage, source in (("cv", cv), ("exploratory", exploratory)):
            result[stage][name] = summarize(source["rows"], config, tropes, fast_ids)
        summary = result["exploratory"][name]
        print(f"{name}: CAR={summary['trueAcceptance']:.2%} FAR={summary['falseAcceptance']:.2%} "
              f"top-1={summary['classification']['accuracy']:.2%}", flush=True)
    write_json(args.output / "results.json", result)
    production = read_json(args.input / "production.json")
    bundle = read_json(args.input / "templates" / "dba-v2.json")
    refs = held_out_references(training, tropes, bundle, production)
    warmup = examples[0]["contour"]
    warm_ref = refs["single"][examples[0]["tropeId"]]
    observe_match(warmup, warm_ref)
    timings = timing_sample(examples, refs, configs, exploratory["rows"])
    write_json(args.output / "timings.json", {"rows": timings, "summary": {
        key: {"all": stats([row["elapsedMs"] for row in timings if row["configuration"] == key]),
              "byTrope": {trope: stats([row["elapsedMs"] for row in timings
                                        if row["configuration"] == key and row["tropeId"] == trope]) for trope in tropes}}
        for key in configs}})


if __name__ == "__main__":
    main()
