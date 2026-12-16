"""Collect out-of-fold or exploratory scores using the unchanged single-reference matcher."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

from dsp.dba_builder import build_dba, format_contour, voiced_semitones
from experiments.dba.benchmark import Reference, references_for_trope
from experiments.dba.common import read_json, sha256, valid_segments, validate_partitions, write_json
from .features import alignment_features, observe_match, reference_features
from .truncation import PHASE1, PHASE2


FOLDS = 5


def make_folds(training, tropes, fold_count=FOLDS):
    folds = [[] for _ in range(fold_count)]
    for trope in tropes:
        group = [sample for sample in training if sample["tropeId"] == trope]
        if len(group) < fold_count:
            raise ValueError(f"Need at least {fold_count} training takes for {trope}")
        for index, sample in enumerate(group):
            folds[index % fold_count].append(sample)
    return folds


def contour_reference(reference_id, contour):
    return Reference(reference_id, contour["points"], contour["tonicF0Hz"])


def production_reference(record):
    contour = record["referenceContour"]
    points = contour["points"] if isinstance(contour, dict) else contour
    return Reference(record["recordingId"], points, record["referenceTonicF0"])


def fold_references(training, tropes, production):
    references = {}
    for trope in tropes:
        group = [sample for sample in training if sample["tropeId"] == trope]
        if len(group) < 2:
            raise ValueError(f"Not enough training fold renditions for {trope}")
        if trope in production:
            references[trope] = production_reference(production[trope])
        else:
            medoid = build_dba([voiced_semitones(sample["contour"]) for sample in group]).medoid_index
            sample = group[medoid]
            references[trope] = contour_reference(sample["segmentId"], sample["contour"])
    return {"single": references}


def held_out_references(training, tropes, bundle, production):
    methods = {"single": {}, "dba": {}}
    for trope in tropes:
        refs = references_for_trope(trope, training, bundle, production)
        for method in methods:
            methods[method][trope] = refs[method][0]
    return methods


def collect_group(example, *, stage, refs, fold, by_segment):
    source_id = example["segmentId"]
    actual = example["tropeId"]
    group = []
    for method, targets in refs.items():
        for trope, (reference, shape) in targets.items():
            if reference.id == source_id:
                raise ValueError(f"Reference leakage: {source_id}")
            variants = by_segment[source_id] if trope == actual else []
            for version in [example, *variants]:
                observation = observe_match(version["contour"], reference)
                penalties = alignment_features(observation.alignment, shape)
                group.append({
                    "stage": stage, "fold": fold, "method": method, "segmentId": source_id,
                    "actualTropeId": actual, "targetTropeId": trope, "referenceId": reference.id,
                    "variant": version.get("variant", "complete"),
                    "voicedFrames": sum(p["isVoiced"] for p in version["contour"]["points"]),
                    "fastDtwCalls": observation.calls, "penalties": penalties, **observation.score,
                })
    return group


def collect_cases(cases, stages, workers):
    rows = []
    with ProcessPoolExecutor(max_workers=workers) as executor:
        tasks = []
        for stage, fold, references, variants in stages:
            refs = {method: {trope: (reference, reference_features(reference)) for trope, reference in items.items()}
                    for method, items in references.items()}
            for example in cases[fold]:
                tasks.append(executor.submit(collect_group, example, stage=stage, refs=refs, fold=fold,
                                             by_segment={example["segmentId"]: variants[example["segmentId"]]}))
        for index, task in enumerate(tasks, 1):
            rows.extend(task.result())
            if index % 10 == 0 or index == len(tasks):
                print(f"Scored {index}/{len(tasks)} renditions", flush=True)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("cv", "exploratory"))
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE2)
    parser.add_argument("--workers", type=int, default=5)
    args = parser.parse_args()
    segmentation = args.input / "segmentation.json"
    report = read_json(segmentation)
    validate_partitions(report)
    production = read_json(args.input / "production.json")
    trunc_path = args.output / "truncations.json"
    truncated = read_json(trunc_path)
    fingerprint = sha256(segmentation)
    if truncated["segmentationSha256"] != fingerprint:
        raise ValueError("Truncated samples do not match the segmentation report")
    wanted_partition = "train" if args.stage == "cv" else "test"
    variants = {}
    for row in truncated["examples"]:
        if row["partition"] == wanted_partition:
            variants.setdefault(row["segmentId"], []).append(row)
    train = valid_segments(report, "train")
    tropes = list(report["manifest"]["tropeIds"].values())
    fold_provenance = []
    if args.stage == "cv":
        folds = make_folds(train, tropes)
        stages = []
        for index, validation in enumerate(folds):
            ids = {sample["segmentId"] for sample in validation}
            fit = [sample for sample in train if sample["segmentId"] not in ids]
            refs = fold_references(fit, tropes, production)
            stages.append(("cv", index, refs, variants))
            fold_provenance.append({"fold": index, "validationIds": sorted(ids),
                                    "referenceTrainingIds": sorted(row["segmentId"] for row in fit),
                                    "referenceIds": {trope: ref.id for trope, ref in refs["single"].items()}})
    else:
        frozen = read_json(args.output / "configuration.json")
        if frozen["segmentationSha256"] != fingerprint:
            raise ValueError("Freeze thresholds against the current folds before running exploratory data")
        bundle = read_json(args.input / "templates" / "dba-v2.json")
        if bundle["segmentationSha256"] != fingerprint:
            raise ValueError("DBA templates do not match the segmentation report")
        folds = [valid_segments(report, "test")]
        stages = [("exploratory", 0, held_out_references(train, tropes, bundle, production), variants)]
    rows = collect_cases(folds, stages, args.workers)
    write_json(args.output / f"features-{args.stage}.json", {
        "stage": args.stage, "segmentationSha256": fingerprint, "folds": fold_provenance,
        "productionSnapshotSha256": sha256(args.input / "production.json"),
        "configurationSha256": sha256(args.output / "configuration.json") if args.stage == "exploratory" else None,
        "rows": rows,
    })


if __name__ == "__main__":
    main()
