"""Share the original alignments across frozen developer-only score comparisons."""

from threading import RLock

import numpy as np

from dsp.normalizer import normalize_pitch_points
from experiments.phase2.features import observe_match, path_geometry
from experiments.phase3.hybrid import apply_config, collect_features, hybrid_score
from .references import PreparedCache, contour_digest


CONFIGS = ("A", "I", "J", "K", "Hybrid", "Hybrid-DBA")
MATCH_LOCK = RLock()  # The offline observation adapter scopes its FastDTW hook to one comparison.


def details(base, values, config):
    if config["kind"] == "legacy":
        result = {"score": apply_config(base, values, config),
                  "penalties": {key: weight * values[key] for key, weight in config["weights"].items()},
                  "guardPenalty": 0, "guardTriggered": False}
    else:
        result = hybrid_score(base, values, config["settings"], explain=True)
    return {**result, "threshold": config["threshold"], "passed": result["score"] >= config["threshold"]}


def comparison(contour, references, configs, cache=None, digests=None):
    cache = cache if cache is not None else PreparedCache()
    with MATCH_LOCK:
        normalized = {**contour, "points": normalize_pitch_points(contour["points"], contour.get("tonicF0Hz")),
                      "tonicF0Hz": None}
        observations, scores = {}, {}
        for name, config in configs.items():
            method = config["referenceMethod"]
            reference = references[method]
            key = digests[method] if digests else contour_digest(reference)
            if key not in observations:
                ready, shape = cache.get(reference, key)
                observed = observe_match(normalized, ready)
                values, support = collect_features(observed, shape, include_support=True)
                observations[key] = observed, values, support, shape
            observed, values, _, _ = observations[key]
            scores[name] = {**details(observed.score["accuracyScore"], values, config),
                            "production": observed.score, "method": method, "referenceId": reference.id}
    return scores, {method: observations[digests[method] if digests else contour_digest(ref)]
                    for method, ref in references.items() if (digests[method] if digests else contour_digest(ref)) in observations}


def coverage_view(alignment, shape, support):
    """Cross-check each local transition against pitch evidence and distinct sung frames."""
    if alignment is None:
        return {"sections": [], "lagP90": None, "path": []}
    nu, nr = len(alignment.user), len(alignment.reference)
    ui, ri = alignment.path.T
    repeats = np.bincount(ui, minlength=nu)
    weights = np.minimum(1, max(3, 2.5 * nr / nu) / repeats[ui])
    unique_support = np.zeros(nr)
    np.maximum.at(unique_support, ri, weights)
    scores = support * unique_support
    sections = []
    for name, frames in zip(("opening", "middle", "ending"), np.array_split(np.arange(nr), 3)):
        if len(frames):
            salience = shape["salience"][frames]
            mass = float(salience.sum())
            sections.append({"section": name, "from": float(frames[0] / max(1, nr - 1)),
                             "to": float(frames[-1] / max(1, nr - 1)), "salience": mass,
                             "support": float(np.dot(scores[frames], salience) / mass) if mass >= 1 else None})
    lag, excess = path_geometry(alignment.path, nu, nr)
    return {"sections": sections, "lagP90": lag, "pathExcess": excess, "lengthRatio": nu / nr,
            "path": np.c_[ui / max(1, nu - 1), ri / max(1, nr - 1)].tolist(),
            "transitionSupport": scores.tolist()}
