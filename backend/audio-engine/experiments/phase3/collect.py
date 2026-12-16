"""Collect experimental features using the existing training folds or known exploratory set."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from experiments.dba.common import DATASET, OUTPUT, read_json, sha256, valid_segments, validate_partitions, write_json
from experiments.phase2.collect import fold_references, held_out_references
from experiments.phase2.features import observe_match
from experiments.phase2.truncation import PHASE1, PHASE2
from .hybrid import collect_features, prepare_reference


PHASE3 = OUTPUT / "phase3"
INDEPENDENT = DATASET / "independent"


def candidate_rows(example, variants, stage, fold, references):
    actual, source = example["tropeId"], example["segmentId"]
    rows = []
    for method, group in references.items():
        for trope, (reference, shape) in group.items():
            if source == reference.id:
                raise ValueError(f"Reference leakage for {source}")
            versions = [example, *variants] if trope == actual else [example]
            for variant in versions:
                observation = observe_match(variant["contour"], reference)
                rows.append({"stage": stage, "fold": fold, "method": method,
                             "segmentId": source, "actualTropeId": actual, "targetTropeId": trope,
                             "variant": variant.get("variant", "complete"), "referenceId": reference.id,
                             "fastDtwCalls": observation.calls, "features": collect_features(observation, shape),
                             **observation.score})
    return rows


def check_baseline(rows, prior):
    def key(row):
        return row["segmentId"], row["targetTropeId"], row["variant"], row["method"]

    expected = {key(row): row for row in prior}
    actual = {key(row): row for row in rows}
    fields = ("referenceId", "accuracyScore", "pitchAccuracy", "timingAccuracy", "dtwDistance", "isPassed", "feedbackHebrew")
    if expected.keys() != actual.keys() or len(actual) != len(rows):
        raise ValueError("Phase 2 candidate pairs were not reproduced")
    if any(expected[k][field] != row[field] for k, row in actual.items() for field in fields):
        raise ValueError("Original scorer or reference differed from phase 2")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("cv", "exploratory"))
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--previous", type=Path, default=PHASE2)
    parser.add_argument("--output", type=Path, default=PHASE3)
    parser.add_argument("--workers", type=int, default=5)
    args = parser.parse_args()
    segmentation = args.input / "segmentation.json"
    report = read_json(segmentation)
    validate_partitions(report)
    prior_path = args.previous / f"features-{args.stage}.json"
    prior = read_json(prior_path)
    truncations = read_json(args.previous / "truncations.json")
    fingerprint = sha256(segmentation)
    if any(item["segmentationSha256"] != fingerprint for item in (prior, truncations)):
        raise ValueError("Phase 2 artifacts do not match the validated segmentation")
    partition = "train" if args.stage == "cv" else "test"
    by_segment = {}
    for variant in truncations["examples"]:
        if variant["partition"] == partition:
            by_segment.setdefault(variant["segmentId"], []).append(variant)
    train = valid_segments(report, "train")
    tropes = list(report["manifest"]["tropeIds"].values())
    production = read_json(args.input / "production.json")
    tasks = []
    if args.stage == "cv":
        for fold in prior["folds"]:
            held = set(fold["validationIds"])
            fit = [row for row in train if row["segmentId"] in fold["referenceTrainingIds"]]
            if held.intersection(row["segmentId"] for row in fit):
                raise ValueError("Held-out training fold overlaps its reference set")
            refs = fold_references(fit, tropes, production)
            tasks.append((fold["fold"], [row for row in train if row["segmentId"] in held], refs))
        frozen_hash = None
    else:
        frozen_path = args.output / "frozen.json"
        frozen = read_json(frozen_path)
        if frozen["development"]["segmentationSha256"] != fingerprint:
            raise ValueError("Freeze the configuration using the matching training fold artifacts")
        frozen_hash = sha256(frozen_path)
        bundle = read_json(args.input / "templates" / "dba-v2.json")
        refs = held_out_references(train, tropes, bundle, production)
        tasks.append((0, valid_segments(report, "test"), refs))
    rows = []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        futures = []
        for fold, cases, methods in tasks:
            prepared = {method: {trope: (ref, prepare_reference(ref)) for trope, ref in group.items()}
                        for method, group in methods.items()}
            futures.extend(pool.submit(candidate_rows, row, by_segment[row["segmentId"]], args.stage, fold, prepared)
                           for row in cases)
        for index, future in enumerate(futures, 1):
            rows.extend(future.result())
            if index % 10 == 0 or index == len(futures):
                print(f"Collected {index}/{len(futures)} examples", flush=True)
    check_baseline(rows, prior["rows"])
    write_json(args.output / f"pairs-{args.stage}.json", {"stage": args.stage, "folds": prior["folds"],
               "segmentationSha256": fingerprint, "sourcePairsSha256": sha256(prior_path),
               "frozenSha256": frozen_hash, "rows": rows})


if __name__ == "__main__":
    main()
