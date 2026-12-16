"""Tune operating points on out-of-fold training pairs and freeze configurations."""

import argparse
from pathlib import Path

import numpy as np

from experiments.dba.benchmark import PASS
from experiments.dba.common import read_json, sha256, write_json
from .features import FEATURES, experimental_score
from .metrics import TARGET_ACCEPTANCE, THRESHOLDS, choose_threshold, metrics, operating_key
from .truncation import PHASE2


SINGLE_FEATURE_CONFIGS = dict(zip(("C", "D", "E", "F", "G", "H", "K"), FEATURES))
WEIGHTS = (4, 8, 16, 24, 36, 48)


def configuration(weights, threshold, reference="single", *, by_trope=None):
    return {"weights": dict(weights), "threshold": threshold, "thresholdsByTrope": by_trope or {},
            "referenceMethod": reference}


def threshold_for(config, trope):
    return config["thresholdsByTrope"].get(trope, config["threshold"])


def score_row(row, config):
    return experimental_score(row["accuracyScore"], row["penalties"], config["weights"])


def classify(rows, scores, tropes):
    grouped = {}
    for row, score in zip(rows, scores, strict=True):
        segment = grouped.setdefault(row["segmentId"], (row["actualTropeId"], {}))
        segment[1][row["targetTropeId"]] = score
    matrix = {actual: dict.fromkeys(tropes, 0) for actual in tropes}
    ties = 0
    for actual, values in grouped.values():
        if set(values) != set(tropes):
            raise ValueError("Classification requires all targets for each labelled rendition")
        maximum = max(values.values())
        winners = [trope for trope in tropes if values[trope] == maximum]
        ties += len(winners) > 1
        matrix[actual][winners[0]] += 1
    hits = sum(matrix[trope][trope] for trope in tropes)
    return {"accuracy": hits / len(grouped), "hits": hits, "total": len(grouped), "ties": ties, "matrix": matrix}


def validate_cv(payload):
    if payload["stage"] != "cv" or any(row["stage"] != "cv" for row in payload["rows"]):
        raise ValueError("Tuning requires training-only cross-validation scores")
    validation = set()
    by_fold = {}
    for fold in payload["folds"]:
        held = set(fold["validationIds"])
        if validation & held or held.intersection(fold["referenceTrainingIds"]):
            raise ValueError("Training/reference overlap in cross-validation folds")
        if held.intersection(fold["referenceIds"].values()):
            raise ValueError("A validation performance was used as a reference")
        validation.update(held)
        by_fold[fold["fold"]] = fold
    for row in payload["rows"]:
        fold = by_fold[row["fold"]]
        if (row["segmentId"] not in fold["validationIds"] or row["method"] != "single"
                or row["referenceId"] != fold["referenceIds"][row["targetTropeId"]]):
            raise ValueError("A row was scored outside its held-out fold or against an unexpected reference")


def fit_configurations(payload):
    validate_cv(payload)
    complete = [row for row in payload["rows"] if row["variant"] == "complete"]
    incomplete = [row for row in payload["rows"] if row["variant"] != "complete"]
    tropes = list(dict.fromkeys(row["targetTropeId"] for row in complete))
    fit_cache = {}
    labels = np.asarray([row["actualTropeId"] == row["targetTropeId"] for row in complete])
    thresholds = np.asarray(THRESHOLDS)[:, None]

    def fit(weights):
        key = tuple(sorted(weights.items()))
        if key not in fit_cache:
            scores = np.asarray([experimental_score(row["accuracyScore"], row["penalties"], weights)
                                 for row in complete])
            decisions = scores[None, :] >= thresholds
            recalls = (decisions & labels).sum(axis=1) / labels.sum()
            fars = (decisions & ~labels).sum(axis=1) / (~labels).sum()
            best = max(range(len(THRESHOLDS)), key=lambda i: (
                *operating_key({"trueAcceptance": recalls[i], "falseAcceptance": fars[i]}), THRESHOLDS[i]))
            threshold = THRESHOLDS[best]
            config = configuration(weights, threshold)
            decisions_best = decisions[best]
            result = metrics(labels.tolist(), decisions_best.tolist())
            result.update(classification=classify(complete, scores, tropes)["accuracy"],
                          incompleteAccepted=sum(score_row(row, config) >= threshold for row in incomplete),
                          incompleteTotal=len(incomplete))
            fit_cache[key] = config, result
        return fit_cache[key]

    def rank(candidate):
        config, result = candidate
        passed_floor = result["trueAcceptance"] >= TARGET_ACCEPTANCE
        return (passed_floor, -result["falseAcceptance"] if passed_floor else result["trueAcceptance"],
                -result["incompleteAccepted"], result["classification"], result["trueAcceptance"],
                -len(config["weights"]), -sum(config["weights"].values()))

    baseline, _ = fit({})
    configurations = {"A": configuration({}, PASS), "B": baseline}
    specific_thresholds = {}
    for trope in tropes:
        group = [row for row in complete if row["targetTropeId"] == trope]
        scores = [row["accuracyScore"] for row in group]
        specific_thresholds[trope] = choose_threshold(group, scores, minimum=0.90)["threshold"]
    configurations["B-trope"] = configuration({}, baseline["threshold"], by_trope=specific_thresholds)
    independent = {}
    for config_id, name in SINGLE_FEATURE_CONFIGS.items():
        candidates = [fit({name: weight}) for weight in WEIGHTS]
        independent[config_id] = candidates
        configurations[config_id] = max(candidates, key=rank)[0]

    # Add one feature at a time after the independent fits. Keep sparsity as a tie breaker.
    beam = sorted([candidate for candidates in independent.values() for candidate in candidates],
                  key=rank, reverse=True)[:5]
    winner = max([fit({}), *beam], key=rank)
    for _ in range(3):
        candidates = {tuple(sorted((*candidate[0]["weights"].items(), (name, weight))))
                      for candidate in beam for name in FEATURES if name not in candidate[0]["weights"]
                      for weight in WEIGHTS}
        beam = sorted((fit(dict(weights)) for weights in sorted(candidates)), key=rank, reverse=True)[:5]
        winner = max([winner, *beam], key=rank)
    configurations["I"] = winner[0]
    configurations["J"] = dict(winner[0], referenceMethod="dba")
    for name in winner[0]["weights"]:
        ablated = {feature: weight for feature, weight in winner[0]["weights"].items() if feature != name}
        configurations[f"I-minus-{name}"] = fit(ablated)[0]
    configurations = {name: configurations[name] for name in (
        "A", "B", "B-trope", "C", "D", "E", "F", "G", "H", "I", "J", "K",
        *(key for key in configurations if key.startswith("I-minus-")))}
    return configurations, [dict(configuration=config, trainingMetrics=result) for config, result in fit_cache.values()]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=PHASE2)
    args = parser.parse_args()
    cv_path = args.output / "features-cv.json"
    cv = read_json(cv_path)
    configs, candidates = fit_configurations(cv)
    write_json(args.output / "configuration.json", {
        "selectionStage": "training_out_of_fold_only", "segmentationSha256": cv["segmentationSha256"],
        "crossValidationSha256": sha256(cv_path), "configurations": configs,
    })
    write_json(args.output / "search-cv.json", candidates)
    for name, config in configs.items():
        print(name, config, flush=True)


if __name__ == "__main__":
    main()
