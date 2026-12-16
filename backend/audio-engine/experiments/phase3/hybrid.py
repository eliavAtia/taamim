"""Experimental penalties using one production DTW comparison and its winning path."""

import numpy as np

from dsp import dtw_matcher
from dsp.normalizer import normalize_pitch_points, smooth_semitone_contour
from dsp.scoring_config import LEGACY_V1_CONFIG
from experiments.phase2.features import (
    FEATURES, alignment_features, deltas, experimental_score, observe_match, reference_features,
)


CHANNELS = (*FEATURES, "opening", "middle", "ending", "transition")
GROUPS = (("direction", "derivative", "range", "turning"), ("warp", "coverage"),
          ("endpoints", "opening", "middle", "ending", "transition"))
I_WEIGHTS = {"direction": 24, "range": 8, "warp": 24}


def prepare_reference(reference):
    shape = reference_features(reference)
    points = normalize_pitch_points(reference.points, reference.tonic)
    values = [point["semitoneRel"] for point in points if point.get("isVoiced", True)]
    values = smooth_semitone_contour(values, window_size=5 if len(values) >= 12 else 3)
    local_change = deltas(values)
    shape["localChange"] = local_change
    shape["salience"] = np.clip((np.abs(local_change) - .20) / 1.30, 0, 1)
    return shape


def section_features(alignment, shape):
    """Measure sung support for characteristic changes in each third of the reference."""
    user, reference = alignment.user, alignment.reference
    ui, ri = alignment.path.T
    lagged = deltas(user)[ui]
    expected = shape["localChange"][ri]
    error = np.abs(user[ui] - reference[ri])
    pitch_support = np.clip((1.9 - error) / 1.3, 0, 1)
    motion_support = np.clip((lagged * np.sign(expected) + .25) / (.25 + .55 * np.abs(expected)), 0, 1)
    support = np.zeros(len(reference))
    np.maximum.at(support, ri, pitch_support * motion_support)
    salience = shape["salience"]
    transition_loss = np.clip(1 - support, 0, 1)
    # Avoid turning a single incidental peak into a segment-level omission.
    def weighted_loss(loss, weights):
        return float(np.dot(loss, weights) / max(1.5, weights.sum()))

    sections = np.array_split(np.arange(len(reference)), 3)
    features = {name: weighted_loss(transition_loss[idx], salience[idx])
                for name, idx in zip(("opening", "middle", "ending"), sections)}
    features["transition"] = weighted_loss(transition_loss, salience)
    features["relativeLength"] = len(user) / len(reference)
    return features, support


def collect_features(observation, shape, *, include_support=False):
    alignment = observation.alignment
    features = alignment_features(alignment, shape)
    if alignment is None:
        features.update(dict.fromkeys(("opening", "middle", "ending", "transition", "relativeLength"), 0.0))
        support = np.array([])
    elif alignment.distance <= 1e-6 and len(alignment.user) == len(alignment.reference) and np.allclose(
            alignment.user, alignment.reference, atol=1e-6, rtol=0):
        features.update(dict.fromkeys(("opening", "middle", "ending", "transition"), 0.0), relativeLength=1.0)
        support = np.ones(len(alignment.reference))
    else:
        sections, support = section_features(alignment, shape)
        features.update(sections)
    return (features, support) if include_support else features


def spec(weights=None, *, tolerance=None, power=1, cap=100, adaptive=False, conditional=False,
         deduplicate=False, guard=None):
    return {"weights": weights or {}, "tolerance": tolerance or {}, "power": power, "cap": cap,
            "adaptive": adaptive, "conditional": conditional, "deduplicate": deduplicate, "guard": guard}


def hybrid_score(base, values, settings, *, explain=False):
    """Use the same scalar/vector equations for decision diagnostics and offline selection."""
    weights = settings["weights"]
    terms = {}
    if settings["adaptive"]:
        ratio = np.maximum(values["relativeLength"], 1e-6)
        pace = np.minimum(ratio, 1 / ratio)
        allowance = np.clip((.88 - pace) / .55, 0, 1) * (1 - values["transition"])
    for key, weight in weights.items():
        floor = settings["tolerance"].get(key, 0)
        if settings["adaptive"] and key in ("direction", "warp", "range", "derivative"):
            floor = np.minimum(floor + .30 * allowance, .90)
        excess = np.maximum(values[key] - floor, 0) / (1 - floor)
        terms[key] = weight * excess ** settings["power"]

    if settings["deduplicate"]:
        for group in GROUPS:
            group_terms = [terms[key] for key in group if key in terms]
            if len(group_terms) > 1:
                combined = sum(group_terms)
                scale = np.divide(np.maximum.reduce(group_terms), combined, out=np.ones_like(combined, dtype=float),
                                  where=np.asarray(combined) > 0)
                for key in group:
                    if key in terms:
                        terms[key] *= scale

    if settings["conditional"]:
        independent = np.stack((np.maximum(values["direction"], values["range"]),
                                np.maximum(values["warp"], values["coverage"]), values["transition"]))
        corroboration = np.sort(independent, axis=0)[1]
        factor = .45 + .55 * np.clip((corroboration - .15) / .40, 0, 1)
        terms = {key: value * factor for key, value in terms.items()}

    total = sum(terms.values())
    penalty = np.minimum(settings["cap"], total)
    before_guard = np.maximum(0, base - penalty)
    guard = settings["guard"]
    triggered = False
    if guard is not None:
        missing = np.maximum.reduce([values[name] for name in ("opening", "middle", "ending")])
        triggered = (values["relativeLength"] < guard["lengthRatio"]) & (missing >= guard["missingEvidence"])
    score = np.round(np.where(triggered, np.minimum(before_guard, 55), before_guard), 1)
    if explain:
        scale = float(penalty / total) if total else 1.0
        return {"score": float(score), "penalties": {key: float(value * scale) for key, value in terms.items()},
                "capReduction": float(total - penalty), "guardPenalty": float(before_guard - np.where(
                    triggered, np.minimum(before_guard, 55), before_guard)), "guardTriggered": bool(triggered)}
    return score


def apply_config(base, features, config):
    if config["kind"] == "legacy":
        return experimental_score(base, features, config["weights"])
    return float(hybrid_score(base, features, config["settings"]))


def compare(contour, reference, shape, config):
    """Profile one expected reference. Cross-trope comparisons belong to the offline caller."""
    if config["kind"] == "legacy" and not config["weights"]:
        result = dtw_matcher.match_pitch_contours(contour["points"], reference.points, contour.get("tonicF0Hz"),
                                                  reference.tonic, pass_threshold=config["threshold"],
                                                  config=LEGACY_V1_CONFIG)
        return result["accuracyScore"]
    observation = observe_match(contour, reference)
    if config["kind"] == "legacy":
        features = alignment_features(observation.alignment, shape, tuple(config["weights"]))
    else:
        features = collect_features(observation, shape)
    return apply_config(observation.score["accuracyScore"], features, config)
