"""Evaluate single, DBA, and multiple references against one held-out partition."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from functools import partial
from inspect import signature
from pathlib import Path
import platform
from time import perf_counter_ns, thread_time_ns
from unittest.mock import patch

import numpy as np

from dsp import dtw_matcher
from .common import OUTPUT, read_json, sha256, valid_segments, validate_partitions, write_json


METHODS = ("single", "dba", "multiple")
PASS = float(signature(dtw_matcher.match_pitch_contours).parameters["pass_threshold"].default)
THRESHOLDS = tuple(dict.fromkeys((PASS, 90.0, 95.0, 97.0)))


@dataclass(frozen=True)
class Reference:
    id: str
    points: list
    tonic: float | None


def references_for_trope(trope, training, bundle, production):
    template = bundle["templates"][trope]
    candidates = {segment["segmentId"]: segment["contour"] for segment in training if segment["tropeId"] == trope}
    used = template["sourceSegmentIds"]
    rejected = template["rejectedOutlierSegmentIds"]
    medoid = template["trainingMedoidSegmentId"]
    if (not used or len(set(used + rejected)) != len(used) + len(rejected)
            or set(used + rejected) != candidates.keys() or medoid not in candidates
            or template["timingAnchorSegmentId"] not in used):
        raise ValueError(f"Template provenance does not match the training partition for {trope}")
    training_refs = [Reference(key, contour["points"], contour["tonicF0Hz"])
                     for key, contour in candidates.items()]
    if trope in production:
        record = production[trope]
        contour = record["referenceContour"]
        points = contour["points"] if isinstance(contour, dict) else contour
        if not points or not any(point.get("isVoiced", True) for point in points):
            raise ValueError(f"No voiced production reference points for {trope}")
        single = Reference(record["recordingId"], points, record["referenceTonicF0"])
    else:
        contour = candidates[medoid]
        single = Reference(medoid, contour["points"], contour["tonicF0Hz"])
    dba = Reference(template["templateVersion"], template["referenceContour"]["points"], None)
    return {"single": [single], "dba": [dba], "multiple": training_refs}


def best_score(contour, refs):
    results = [dtw_matcher.match_pitch_contours(
        contour["points"], ref.points, user_tonic_f0=contour["tonicF0Hz"], reference_tonic_f0=ref.tonic,
    ) for ref in refs]
    winner = max(range(len(results)), key=lambda index: results[index]["accuracyScore"])
    return results[winner], refs[winner].id


def stats(data):
    if not len(data):
        return {"n": 0, **dict.fromkeys(("mean", "median", "min", "max", "std", "p95"))}
    return {"n": len(data), "mean": float(np.mean(data)), "median": float(np.median(data)),
            "min": float(np.min(data)), "max": float(np.max(data)),
            "std": float(np.std(data)), "p95": float(np.percentile(data, 95))}


def acceptance(rows, threshold):
    accepted = sum(row["isPassed"] if threshold == PASS else row["accuracyScore"] >= threshold for row in rows)
    return {"accepted": accepted, "total": len(rows), "rate": accepted / len(rows) if rows else None}


def summarize(rows, examples, tropes, train):
    summary = {}
    for method in METHODS:
        method_rows = [row for row in rows if row["method"] == method]
        matrices = {trope: dict.fromkeys(tropes, 0) for trope in tropes}
        ties = 0
        hits = []
        by_trope = {}
        for sample in examples:
            scores = [row for row in method_rows if row["segmentId"] == sample["segmentId"]]
            maximum = max(row["accuracyScore"] for row in scores)
            winners = [row["targetTropeId"] for row in scores if row["accuracyScore"] == maximum]
            ties += len(winners) > 1
            predicted = next(trope for trope in tropes if trope in winners)
            matrices[sample["tropeId"]][predicted] += 1
            hits.append(predicted == sample["tropeId"])
        for trope in tropes:
            relevant = [row for row in method_rows if row["targetTropeId"] == trope]
            correct = [row for row in relevant if row["actualTropeId"] == trope]
            negative = [row for row in relevant if row["actualTropeId"] != trope]
            thresholds = {}
            for threshold in THRESHOLDS:
                positive_rate = acceptance(correct, threshold)
                thresholds[str(int(threshold))] = {
                    "correctAcceptance": positive_rate,
                    "falseRejectionRate": 1 - positive_rate["rate"],
                    "falseAcceptance": acceptance(negative, threshold),
                }
            measurements = {}
            for label, group in (("correct", correct), ("incorrect", negative)):
                measurements[label] = {key: stats([row[key] for row in group])
                                       for key in ("accuracyScore", "pitchAccuracy", "timingAccuracy")}
                measurements[label]["dtwDistance"] = stats([row["dtwDistance"] for row in group if row["dtwDistance"] != 999.0])
                measurements[label]["earlyRejections"] = sum(row["dtwDistance"] == 999.0 for row in group)

            train_samples = [segment for segment in train if segment["tropeId"] == trope]
            tonic = float(np.median([segment["contour"]["tonicF0Hz"] for segment in train_samples]))
            voiced_frames = float(np.median([segment["voicedFrameCount"] for segment in train_samples]))
            strata = {"pitch": {"low": [], "typical": [], "high": []},
                      "voicedDuration": {"short": [], "typical": [], "long": []}}
            for row in correct:
                delta = 12 * np.log2(row["tonicF0Hz"] / tonic)
                ratio = row["voicedFrameCount"] / voiced_frames
                strata["pitch"]["low" if delta < -2 else "high" if delta > 2 else "typical"].append(row)
                strata["voicedDuration"]["short" if ratio < .75 else "long" if ratio > 1.25 else "typical"].append(row)
            by_trope[trope] = {
                "thresholds": thresholds, "scores": measurements,
                "medianTrainingTonicF0Hz": tonic, "medianTrainingVoicedFrames": voiced_frames,
                "robustness": {dimension: {name: {"acceptance": acceptance(group, PASS),
                                                  "scores": stats([row["accuracyScore"] for row in group])}
                                           for name, group in categories.items()}
                               for dimension, categories in strata.items()},
                "classificationRecall": matrices[trope][trope] / sum(matrices[trope].values()),
                "latencyMs": stats([value for row in relevant for value in row["comparisonMs"]]),
                "fastDtwCalls": stats([row["fastDtwCalls"][0] for row in relevant]),
                "referenceComparisons": relevant[0]["referenceComparisons"],
            }
        summary[method] = {
            "byTrope": by_trope,
            "confusionMatrix": matrices,
            "top1Accuracy": sum(hits) / len(hits),
            "top1Hits": sum(hits), "top1Total": len(hits), "top1Ties": ties,
            "latencyMs": stats([value for row in method_rows for value in row["comparisonMs"]]),
            "fastDtwCalls": dict(Counter(str(row["fastDtwCalls"][0]) for row in method_rows)),
        }
    return summary


def crop_to_voiced_fraction(contour, fraction):
    indices = [index for index, point in enumerate(contour["points"]) if point["isVoiced"]]
    keep = max(1, int(len(indices) * fraction))
    return {**contour, "points": contour["points"][:indices[keep - 1] + 1]}


def score_example(item, *, tropes, references, repetitions):
    example_index, example = item
    contour = example["contour"]
    rows = []
    incomplete = []
    real_fastdtw = dtw_matcher.fastdtw
    calls = 0

    def count_fastdtw(*args, **kwargs):
        nonlocal calls
        calls += 1
        return real_fastdtw(*args, **kwargs)

    with patch.object(dtw_matcher, "fastdtw", count_fastdtw):
        best_score(contour, references[example["tropeId"]]["single"])
        for trope_index, trope in enumerate(tropes):
            measurements = {method: {"comparisonMs": [], "threadCpuMs": [], "fastDtwCalls": []} for method in METHODS}
            for repeat in range(repetitions):
                offset = (example_index + trope_index + repeat) % len(METHODS)
                for method in METHODS[offset:] + METHODS[:offset]:
                    calls = 0
                    started_cpu = thread_time_ns()
                    started = perf_counter_ns()
                    score, winner = best_score(contour, references[trope][method])
                    elapsed = (perf_counter_ns() - started) / 1e6
                    cpu_elapsed = (thread_time_ns() - started_cpu) / 1e6
                    row = measurements[method]
                    row["comparisonMs"].append(elapsed)
                    row["threadCpuMs"].append(cpu_elapsed)
                    row["fastDtwCalls"].append(calls)
                    row.update(score, winningReference=winner)
            rows.extend(dict(row, method=method, segmentId=example["segmentId"],
                             actualTropeId=example["tropeId"], targetTropeId=trope,
                             tonicF0Hz=contour["tonicF0Hz"], voicedFrameCount=example["voicedFrameCount"],
                             referenceComparisons=len(references[trope][method]))
                        for method, row in measurements.items())

        for fraction in (0.25, 0.50):
            cropped = crop_to_voiced_fraction(contour, fraction)
            for method in METHODS:
                score, winner = best_score(cropped, references[example["tropeId"]][method])
                incomplete.append(dict(score, method=method, fraction=fraction, winningReference=winner,
                                       tropeId=example["tropeId"], segmentId=example["segmentId"]))
    return rows, incomplete


def sampled_examples(examples, tropes, sample_per_trope):
    picked = set()
    for trope in tropes:
        group = [example for example in examples if example["tropeId"] == trope]
        indices = np.linspace(0, len(group) - 1, min(sample_per_trope, len(group)), dtype=int)
        picked.update(group[index]["segmentId"] for index in indices)
    return [example for example in examples if example["segmentId"] in picked]


def benchmark(report, bundle, production, repetitions, partition, workers=1, sample_per_trope=None):
    validate_partitions(report)
    if bundle["schemaVersion"] != 1:
        raise ValueError("Unsupported template schema version")
    if min(repetitions, workers) < 1 or partition not in ("test", "validation"):
        raise ValueError("Benchmark requires a held-out partition and positive repetitions and workers")
    if sample_per_trope is not None and sample_per_trope < 1:
        raise ValueError("Sample per trope must be positive")
    train = valid_segments(report, "train")
    examples = valid_segments(report, partition)
    tropes = list(report["manifest"]["tropeIds"].values())
    if set(tropes) != {segment["tropeId"] for segment in examples}:
        raise ValueError(f"Every trope must have at least one usable {partition} example")
    if sample_per_trope is not None:
        examples = sampled_examples(examples, tropes, sample_per_trope)
    references = {trope: references_for_trope(trope, train, bundle, production) for trope in tropes}
    score = partial(score_example, tropes=tropes, references=references, repetitions=repetitions)
    rows = []
    incomplete = []

    def collect(results):
        for index, (example_rows, example_incomplete) in enumerate(results, 1):
            rows.extend(example_rows)
            incomplete.extend(example_incomplete)
            print(f"{partition} {index}/{len(examples)}", end="\r", flush=True)

    if workers == 1:
        collect(map(score, enumerate(examples)))
    else:
        with ProcessPoolExecutor(max_workers=workers) as executor:
            collect(executor.map(score, enumerate(examples)))
    return {
        "partition": partition, "repetitions": repetitions, "workers": workers,
        "samplePerTrope": sample_per_trope, "productionPassThreshold": PASS,
        "environment": {"platform": platform.platform(), "python": platform.python_version()},
        "baseline": {trope: {"kind": "production" if trope in production else "training_medoid",
                            "referenceId": references[trope]["single"][0].id} for trope in tropes},
        "audioPreparationMs": {
            "fullSourceFFmpegDecode": stats([source["decodeMs"] for source in report["sources"]]),
            "segmentPitchExtraction": stats([segment["extractionMs"] for segment in examples]),
            "segmentPyin": stats([segment["pyinMs"] for segment in examples]),
        },
        "summary": summarize(rows, examples, tropes, train),
        "rows": rows, "incompleteRows": incomplete,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--templates", type=Path, required=True)
    parser.add_argument("--production", type=Path)
    parser.add_argument("--partition", choices=("test", "validation"), default="test")
    parser.add_argument("--repetitions", type=int, default=3)
    parser.add_argument("--workers", type=int, default=1, help="Parallel throughput run; use one worker for serial wall time")
    parser.add_argument("--sample-per-trope", type=int, help="Evenly spaced held-out subset for a serial timing check")
    args = parser.parse_args()
    segmentation = args.output / "segmentation.json"
    bundle = read_json(args.templates)
    if bundle["segmentationSha256"] != sha256(segmentation):
        parser.error("Templates were generated from a different segmentation report")
    production = read_json(args.production) if args.production else {}
    result = benchmark(read_json(segmentation), bundle, production, args.repetitions, args.partition,
                       args.workers, args.sample_per_trope)
    result["productionSnapshotProvided"] = args.production is not None
    result["templateSha256"] = sha256(args.templates)
    suffix = "-sample" if args.sample_per_trope is not None else ""
    write_json(args.output / f"benchmark-{args.partition}{suffix}.json", result)
    print()
    for method, summary in result["summary"].items():
        print(f"{method}: top-1 {summary['top1Accuracy']:.1%}, median {summary['latencyMs']['median']:.1f} ms")


if __name__ == "__main__":
    main()
