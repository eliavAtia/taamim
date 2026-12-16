"""Validate the old production baseline and evaluate tempo-independent coverage diagnostics."""

from concurrent.futures import ProcessPoolExecutor
from functools import partial

import numpy as np

from dsp import dtw_matcher
from experiments.dba.common import read_json, valid_segments, write_json
from experiments.phase2.features import observe_match
from experiments.phase3.freeze import frozen_references, load_frozen
from experiments.phase3.hybrid import collect_features, prepare_reference
from .common import FROZEN, LAB, PHASE1
from .compare import coverage_view


def retime(contour, ratio):
    points = contour["points"]
    if len(points) < 2 or ratio <= 0:
        raise ValueError("Tempo probe needs a positive factor and a nonempty phrase")
    size = max(2, round(len(points) * ratio))
    indices = np.rint(np.linspace(0, len(points) - 1, size)).astype(int)
    return {**contour, "points": [{**points[idx], "timestampMs": i * 23} for i, idx in enumerate(indices)],
            "durationMs": size * 23}


def measure(example, *, refs, old_rows, cuts):
    sid, trope, original = example["segmentId"], example["tropeId"], example["contour"]
    ref = refs[trope]
    shape = prepare_reference(ref)
    rows = []
    verified = 0
    for target, other in refs.items():
        actual = dtw_matcher.match_pitch_contours(original["points"], other.points, original["tonicF0Hz"], other.tonic)
        prior = old_rows[sid, target]
        if any(value != prior[key] for key, value in actual.items()):
            raise ValueError(f"Phase 1 production regression: {sid}, {target}")
        verified += 1
    for variant, contour in [("full", original), ("fast_control", retime(original, .68)), ("slow_control", retime(original, 1.45)),
                             *cuts[sid]]:
        observation = observe_match(contour, ref)
        _, support = collect_features(observation, shape, include_support=True)
        view = coverage_view(observation.alignment, shape, support)
        values = [section["support"] for section in view["sections"] if section["support"] is not None]
        rows.append({"segmentId": sid, "tropeId": trope, "variant": variant, "baseScore": observation.score["accuracyScore"],
                     "minimumSupport": min(values) if values else None, "hasAlignment": observation.alignment is not None,
                     "lengthRatio": sum(point["isVoiced"] for point in contour["points"]) / sum(p.get("isVoiced", True) for p in ref.points),
                     **{k: view[k] for k in ("sections", "lagP90")}})
    return rows, verified


def main():
    frozen = load_frozen(FROZEN)
    report = read_json(PHASE1 / "segmentation.json")
    old = read_json(PHASE1 / "benchmark-test.json")
    rows = {(row["segmentId"], row["targetTropeId"]): row for row in old["rows"] if row["method"] == "single"}
    truncated = read_json(PHASE1.parent / "phase2" / "truncations.json")
    cuts = {}
    for row in truncated["examples"]:
        if row["partition"] == "test":
            cuts.setdefault(row["segmentId"], []).append((row["variant"], row["contour"]))
    refs = frozen_references(frozen)["single"]
    worker = partial(measure, refs=refs, old_rows=rows, cuts=cuts)
    with ProcessPoolExecutor(max_workers=4) as pool:
        result = list(pool.map(worker, valid_segments(report, "test")))
    all_rows = [row for group, _ in result for row in group]
    variants = {}
    for key in dict.fromkeys(row["variant"] for row in all_rows):
        items = [row for row in all_rows if row["variant"] == key]
        weakest = [row["minimumSupport"] for row in items if row["minimumSupport"] is not None]
        variants[key] = {"count": len(items), "hasAlignment": sum(row["hasAlignment"] for row in items),
                         "reportedSupport": len(weakest), "medianWeakestSection": float(np.median(weakest)) if weakest else None,
                         "medianVoicedFrameRatio": float(np.median([row["lengthRatio"] for row in items]))}
    checks = sum(count for _, count in result)
    write_json(LAB / "coverage-audit.json", {"productionPairsReproduced": checks, "variants": variants, "rows": all_rows})
    print(f"Verified {checks} production score pairs and inspected {len(all_rows)} coverage cases", flush=True)


if __name__ == "__main__":
    main()
