"""Select hybrid scoring on training folds and freeze references and settings locally."""

import argparse
from dataclasses import asdict
import json
from pathlib import Path

import numpy as np

from experiments.dba.benchmark import Reference
from experiments.dba.common import read_json, sha256, valid_segments, write_json
from experiments.phase2.collect import held_out_references
from experiments.phase2.fit import classify, validate_cv
from experiments.phase2.metrics import THRESHOLDS
from experiments.phase2.truncation import PHASE1, PHASE2
from .collect import PHASE3
from .hybrid import CHANNELS, I_WEIGHTS, hybrid_score, spec


ENGINE = Path(__file__).resolve().parents[2]
SCORING_SOURCES = ("dsp/dtw_matcher.py", "dsp/normalizer.py", "dsp/pitch_extractor.py",
                   "experiments/phase2/features.py", "experiments/phase3/hybrid.py")
FLOORS = {"direction": .12, "derivative": .14, "range": .24, "turning": .23, "warp": .14,
          "coverage": .25, "endpoints": .22, "opening": .22, "middle": .22, "ending": .22, "transition": .22}


def scoring_fingerprints():
    return {name: sha256(ENGINE / name) for name in SCORING_SOURCES}


def load_frozen(path, *, verify_sources: bool = True):
    frozen = read_json(path)
    if frozen["schemaVersion"] != 1 or (verify_sources and frozen["codeSha256"] != scoring_fingerprints()):
        raise ValueError("Frozen references/settings require the original scoring source versions")
    if frozen["development"]["selection"] != "phase2-training-folds-only":
        raise ValueError("Invalid selection provenance")
    return frozen


def frozen_references(frozen):
    return {method: {trope: Reference(**data) for trope, data in group.items()}
            for method, group in frozen["references"].items()}


def select(rows, tropes):
    complete = [row for row in rows if row["variant"] == "complete"]
    cuts = [row for row in rows if row["variant"] != "complete"]
    labels = np.array([row["actualTropeId"] == row["targetTropeId"] for row in complete])
    early = np.array([row["variant"] == "prefix25" for row in cuts])
    cutoff_grid = np.asarray(THRESHOLDS)[:, None]

    def arrays(group):
        base = np.asarray([row["accuracyScore"] for row in group])
        values = {key: np.asarray([row["features"][key] for row in group]) for key in (*CHANNELS, "relativeLength")}
        return base, values

    original, features = arrays(complete)
    original_cut, cut_features = arrays(cuts)
    evaluated = {}

    def rank(metrics):
        recall, far = metrics["car"], metrics["far"]
        return (recall >= .95, recall if recall < .95 else metrics["quarterAccepted"] == 0,
                -metrics["quarterAccepted"], -far, -metrics["incompleteAccepted"], metrics["top1"], recall)

    def evaluate(settings):
        key = json.dumps(settings, sort_keys=True)
        if key not in evaluated:
            clean = hybrid_score(original, features, settings)
            incomplete = hybrid_score(original_cut, cut_features, settings)
            accepted = clean >= cutoff_grid
            accepted_cuts = incomplete >= cutoff_grid
            car = (accepted & labels).sum(axis=1) / labels.sum()
            far = (accepted & ~labels).sum(axis=1) / (~labels).sum()
            quarters = (accepted_cuts & early).sum(axis=1)
            cut_counts = accepted_cuts.sum(axis=1)
            top1 = classify(complete, clean, tropes)["accuracy"]
            points = [{"threshold": threshold, "car": float(r), "far": float(f), "top1": top1,
                       "quarterAccepted": int(q), "incompleteAccepted": int(c)}
                      for threshold, r, f, q, c in zip(THRESHOLDS, car, far, quarters, cut_counts)]
            evaluated[key] = (settings, max(points, key=lambda point: (rank(point), point["threshold"])))
        return evaluated[key]

    def choose(settings):
        return max((evaluate(s) for s in settings), key=lambda item: (rank(item[1]), -len(item[0]["weights"])))

    guards = [{"lengthRatio": ratio, "missingEvidence": missing}
              for ratio in (.40, .48, .55) for missing in (.40, .60)]
    features_independent = ("direction", "range", "warp", "coverage", "transition", "endpoints", "opening", "ending", "middle")
    independent = {
        "guard": [spec(guard=guard) for guard in guards],
        "tolerance": [spec(I_WEIGHTS, tolerance={k: FLOORS[k] for k in I_WEIGHTS})],
        "nonlinear": [spec(I_WEIGHTS, power=2)],
        "adaptive": [spec(I_WEIGHTS, adaptive=True)],
        "cap": [spec(I_WEIGHTS, cap=cap) for cap in (12, 18, 24)],
        "conditional": [spec(I_WEIGHTS, conditional=True)],
        "deduplicate": [spec(I_WEIGHTS, deduplicate=True)],
        **{name: [spec({name: w}) for w in (8, 20, 32, 48)] for name in features_independent},
    }
    results = {name: choose(variants) for name, variants in independent.items()}
    single = [results[name][0] for name in features_independent]
    beam = sorted((evaluate(s) for s in single), key=lambda item: rank(item[1]), reverse=True)[:4]
    combinations = [spec(I_WEIGHTS), *single]
    for _ in range(2):
        expanded = [spec({**s["weights"], name: w}) for s, _ in beam for name in features_independent
                    if name not in s["weights"] for w in (8, 20, 32)]
        beam = sorted((evaluate(s) for s in expanded), key=lambda item: rank(item[1]), reverse=True)[:4]
        combinations.extend(s for s, _ in beam)
    best_guard = results["guard"][0]["guard"]
    alternatives = []
    for core in combinations:
        weights = core["weights"]
        floor = {key: FLOORS[key] for key in weights}
        alternatives.extend((core, spec(weights, tolerance=floor), spec(weights, cap=24),
                             spec(weights, guard=best_guard), spec(weights, adaptive=True, guard=best_guard),
                             spec(weights, tolerance=floor, deduplicate=True, conditional=True, guard=best_guard),
                             spec(weights, tolerance=floor, cap=24, deduplicate=True, guard=best_guard)))
    results["Hybrid"] = choose(s for s in alternatives if len(s["weights"]) >= 2)
    # Re-evaluate peak rejection with each component removed, keeping the remaining penalties frozen.
    winner = results["Hybrid"][0]
    for feature in winner["weights"]:
        reduced = {key: weight for key, weight in winner["weights"].items() if key != feature}
        results[f"Hybrid-minus-{feature}"] = evaluate(dict(winner, weights=reduced))
    configs = {name: {"kind": "hybrid", "threshold": point["threshold"], "settings": settings,
                      "referenceMethod": "single"} for name, (settings, point) in results.items()}
    return configs, {name: point for name, (_, point) in results.items()}, len(evaluated)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--previous", type=Path, default=PHASE2)
    parser.add_argument("--output", type=Path, default=PHASE3)
    args = parser.parse_args()
    cv_path = args.output / "pairs-cv.json"
    cv = read_json(cv_path)
    validate_cv(cv)
    segmentation = args.input / "segmentation.json"
    report = read_json(segmentation)
    fingerprint = sha256(segmentation)
    prior_path = args.previous / "features-cv.json"
    if cv["sourcePairsSha256"] != sha256(prior_path) or cv["segmentationSha256"] != fingerprint:
        raise ValueError("Training folds must match the validated phase 2 training inputs")
    training = valid_segments(report, "train")
    if {row["segmentId"] for row in cv["rows"]} != {row["segmentId"] for row in training}:
        raise ValueError("Configuration selection requires exactly the development training partition")
    tropes = list(report["manifest"]["tropeIds"].values())
    configs, selection_metrics, searches = select(cv["rows"], tropes)
    legacy = read_json(args.previous / "configuration.json")["configurations"]
    configs = {**{name: dict(legacy[name], kind="legacy") for name in ("A", "I", "J", "K")}, **configs}
    configs["Hybrid-DBA"] = dict(configs["Hybrid"], referenceMethod="dba")
    bundle_path = args.input / "templates" / "dba-v2.json"
    bundle = read_json(bundle_path)
    if bundle["segmentationSha256"] != fingerprint:
        raise ValueError("DBA references must be from the existing training partition")
    production = read_json(args.input / "production.json")
    refs = held_out_references(training, tropes, bundle, production)
    snapshot = {"schemaVersion": 1, "codeSha256": scoring_fingerprints(), "configurations": configs,
                "independentConfigurations": ["A", "I", "J", "K", "Hybrid", "Hybrid-DBA"],
                "development": {"selection": "phase2-training-folds-only", "segmentationSha256": fingerprint,
                                "cvSha256": sha256(cv_path), "dbaTemplateSha256": sha256(bundle_path),
                                "knownRecordingSha256": [source["sha256"] for source in report["sources"]]},
                "tropeIds": tropes, "references": {method: {trope: asdict(ref) for trope, ref in group.items()}
                                                  for method, group in refs.items()}}
    out = args.output / "frozen.json"
    if out.exists() and read_json(out) != snapshot:
        raise ValueError("Conflicting frozen configuration. Preserve it and use a new experiment directory.")
    if not out.exists():
        write_json(out, snapshot)
    write_json(args.output / "selection.json", {"candidatesEvaluated": searches, "metrics": selection_metrics})
    print(f"Frozen {out} ({sha256(out)})", flush=True)
    print("Hybrid", configs["Hybrid"], selection_metrics["Hybrid"], flush=True)


if __name__ == "__main__":
    main()
