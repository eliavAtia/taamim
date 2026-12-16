"""Inspect the actual false accepts from phase 1 and two one-factor counterfactuals."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from dsp.dtw_matcher import pitch_accuracy_from_distance
from dsp.normalizer import normalize_pitch_points
from experiments.dba.common import read_json, valid_segments, write_json
from .collect import held_out_references
from .features import extrema, observe_match, path_geometry, reference_coverage
from .truncation import PHASE1, PHASE2


def unsmoothed_voiced(points, tonic):
    return [point["semitoneRel"] for point in normalize_pitch_points(points, tonic)
            if point.get("isVoiced", True)]


def audit_case(item):
    old, contour, reference = item
    observation = observe_match(contour, reference)
    if observation.score["accuracyScore"] != old["accuracyScore"]:
        raise ValueError("The audit must use the original score and reference")
    best = observation.alignment
    if best is None:
        raise ValueError("Only compared performances can be audited")
    zero = observe_match(contour, reference, no_drift=True)
    unsmoothed = observe_match(contour, reference, no_smoothing=True)
    ui, ri = best.path.T
    lag, excess = path_geometry(best.path, len(best.user), len(best.reference))
    u, r = best.user[ui], best.reference[ri]
    corr = float(np.corrcoef(u, r)[0, 1]) if u.std() > 1e-4 and r.std() > 1e-4 else None
    coverage, worst_section = reference_coverage(best)
    monotone_penalty = bool(np.ptp(best.reference) >= 2 and np.ptp(best.user) < 0.5)
    return {
        "segmentId": old["segmentId"], "actualTropeId": old["actualTropeId"],
        "targetTropeId": old["targetTropeId"], "referenceId": reference.id, **observation.score,
        "scoreWithoutDrift": zero.score["accuracyScore"], "scoreWithoutSmoothing": unsmoothed.score["accuracyScore"],
        "shift": best.shift, "calibratedPitchBeforePenalties": pitch_accuracy_from_distance(best.distance),
        "zeroShiftDistance": dict(observation.shift_distances).get(0.0),
        "voicedDurationRatio": min(len(best.user), len(best.reference)) / max(len(best.user), len(best.reference)),
        "maximumPitchRangeUser": float(np.ptp(best.user)), "maximumPitchRangeReference": float(np.ptp(best.reference)),
        "absoluteLagP90": lag, "excessPathFraction": excess, "alignedCorrelation": corr,
        "correlationPenaltyApplied": bool(not monotone_penalty and best.distance > 0.65 and len(best.path) >= 6
                                          and np.std(best.reference) >= 0.85 and corr is not None and corr < 0.35),
        "meanReferenceCoverage": coverage, "worstQuarterCoverage": worst_section,
        "userExtremaBeforeSmoothing": sum(len(points) for points in extrema(unsmoothed_voiced(contour["points"], contour["tonicF0Hz"]))),
        "userExtremaAfterSmoothing": sum(len(points) for points in extrema(best.user)),
        "referenceExtremaBeforeSmoothing": sum(len(points) for points in extrema(unsmoothed_voiced(reference.points, reference.tonic))),
        "referenceExtremaAfterSmoothing": sum(len(points) for points in extrema(best.reference)),
        "userSemitones": best.user.tolist(), "referenceSemitones": best.reference.tolist(), "path": best.path.tolist(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE2)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    phase1 = read_json(args.input / "benchmark-test.json")
    segmentation = read_json(args.input / "segmentation.json")
    templates = read_json(args.input / "templates" / "dba-v2.json")
    production = read_json(args.input / "production.json")
    tropes = list(segmentation["manifest"]["tropeIds"].values())
    refs = held_out_references(valid_segments(segmentation, "train"), tropes, templates, production)["single"]
    samples = {sample["segmentId"]: sample["contour"] for sample in valid_segments(segmentation, "test")}
    rows = [row for row in phase1["rows"] if row["method"] == "single" and row["isPassed"]]
    tasks = [(row, samples[row["segmentId"]], refs[row["targetTropeId"]]) for row in rows]
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        evidence = list(executor.map(audit_case, tasks))
    write_json(args.output / "audit.json", evidence)
    print(f"Audited {len(evidence)} accepted attempts at the production threshold", flush=True)


if __name__ == "__main__":
    main()
