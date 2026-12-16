"""Inspect the production alignment and derive experimental, bounded shape penalties."""

from contextlib import ExitStack
from dataclasses import dataclass
from math import isfinite
from unittest.mock import patch

import numpy as np
from scipy.signal import find_peaks

from dsp import dtw_matcher
from dsp.normalizer import normalize_pitch_points, smooth_semitone_contour
from dsp.scoring_config import LEGACY_V1_CONFIG


SHIFTS = (-0.5, -0.25, 0.0, 0.25, 0.5)
FEATURES = ("direction", "derivative", "range", "turning", "warp", "coverage", "endpoints")


@dataclass(frozen=True)
class Alignment:
    user: np.ndarray
    reference: np.ndarray
    path: np.ndarray
    shift: float
    distance: float


@dataclass(frozen=True)
class Observation:
    score: dict
    alignment: Alignment | None
    shift_distances: tuple
    calls: int


def validate_points(points, tonic=None):
    voiced = [point for point in points if point.get("isVoiced", True)]
    try:
        if tonic is not None and not isfinite(tonic):
            raise ValueError("Invalid tonic")
        if any(not isfinite(point.get("semitoneRel", 0.0)) or not isfinite(point.get("f0Hz") or 0.0)
               for point in voiced):
            raise ValueError("Non-finite voiced pitch")
    except TypeError as error:
        raise ValueError("Voiced pitch and tonic must be numeric") from error


def observe_match(contour, reference, *, no_drift=False, no_smoothing=False):
    """Capture the winning path without recomputing DTW or changing the production module."""
    validate_points(contour["points"], contour.get("tonicF0Hz"))
    production_fastdtw = dtw_matcher.fastdtw
    candidates = []
    calls = 0
    shift_index = 0

    def observe(user, ref, *, dist):
        nonlocal calls, shift_index
        shift = SHIFTS[shift_index]
        shift_index += 1
        if no_drift and shift != 0:
            return float("inf"), [(0, 0)]
        distance, path = production_fastdtw(user, ref, dist=dist)
        calls += 1
        candidates.append((user, ref, path, shift, distance / len(path)))
        return distance, path

    with ExitStack() as scope:
        scope.enter_context(patch.object(dtw_matcher, "fastdtw", observe))
        if no_smoothing:
            scope.enter_context(patch.object(dtw_matcher, "smooth_semitone_contour",
                                             lambda values, window_size: np.asarray(values, dtype=np.float32)))
        result = dtw_matcher.match_pitch_contours(contour["points"], reference.points,
                                                  contour.get("tonicF0Hz"), reference.tonic,
                                                  config=LEGACY_V1_CONFIG)
    if not candidates:
        return Observation(result, None, (), calls)
    user, ref, path, shift, distance = min(candidates, key=lambda candidate: candidate[-1])
    best = Alignment(user[:, 0], ref[:, 0], np.asarray(path, dtype=int), shift, distance)
    return Observation(result, best, tuple((candidate[-2], candidate[-1]) for candidate in candidates), calls)


def deltas(values):
    """Compare changes over the same phrase fraction at different vocal tempos."""
    frames = np.arange(len(values))
    lag = max(1, round(0.04 * len(values)))
    return values[np.minimum(frames + lag, len(values) - 1)] - values[np.maximum(frames - lag, 0)]


def span(values):
    low, high = np.quantile(values, (0.05, 0.95))
    return high - low


def extrema(values):
    values = np.asarray(values)
    settings = {"prominence": 0.65, "distance": max(1, round(0.08 * len(values)))}
    peaks = find_peaks(values, **settings)[0]
    valleys = find_peaks(-values, **settings)[0]
    return peaks, valleys


def edges(values):
    if len(values) == 1:
        return np.array([values[0], values[0], 0.0, 0.0])
    width = max(2, round(len(values) * 0.12))
    edge = max(1, width // 2)
    return np.array([np.median(values[:width]), np.median(values[-width:]),
                     np.median(values[edge:width]) - np.median(values[:edge]),
                     np.median(values[-edge:]) - np.median(values[-width:-edge])])


def reference_features(reference, requested=FEATURES):
    """Precompute reference descriptors using the same smooth semitones as DTW."""
    validate_points(reference.points, reference.tonic)
    values = [point["semitoneRel"] for point in normalize_pitch_points(reference.points, reference.tonic)
              if point.get("isVoiced", True)]
    if not values:
        raise ValueError(f"Empty voiced reference: {reference.id}")
    values = smooth_semitone_contour(values, window_size=5 if len(values) >= 12 else 3)
    return shape_descriptors(values, requested)


def shape_descriptors(values, requested):
    shape = {}
    if "direction" in requested or "derivative" in requested:
        shape["derivative"] = deltas(values)
    if "range" in requested:
        shape["range"] = span(values)
    if "turning" in requested:
        shape["turning"] = extrema(values)
    if "endpoints" in requested:
        shape["endpoints"] = edges(values)
    return shape


def turning_mismatch(user_turns, ref_turns, user_idx, ref_idx, user_size, ref_size):
    mismatch = []
    mapped = np.bincount(ref_idx, weights=user_idx, minlength=ref_size) / np.bincount(ref_idx, minlength=ref_size)
    for user_points, ref_points in zip(user_turns, ref_turns):
        if not len(user_points) or not len(ref_points):
            mismatch.append(float(bool(len(user_points) or len(ref_points))))
            continue
        distances = np.abs(user_points[:, None] - mapped[ref_points]) / max(1, user_size - 1)
        unmatched = (np.minimum(distances.min(axis=0) / 0.18, 1).mean()
                     + np.minimum(distances.min(axis=1) / 0.18, 1).mean()) / 2
        count_gap = abs(len(user_points) - len(ref_points)) / max(len(user_points), len(ref_points))
        mismatch.append(0.75 * unmatched + 0.25 * count_gap)
    return float(np.mean(mismatch))


def path_geometry(path, user_size, ref_size):
    user_idx, ref_idx = path.T
    lag = np.abs(user_idx / max(1, user_size - 1) - ref_idx / max(1, ref_size - 1))
    excess = (len(path) - max(user_size, ref_size)) / min(user_size, ref_size)
    return float(np.quantile(lag, 0.9)), float(excess)


def reference_coverage(alignment):
    """Score supported reference frames by pitch error and reuse of the same sung frame."""
    user_idx, ref_idx = alignment.path.T
    nu, nr = len(alignment.user), len(alignment.reference)
    weights = np.clip((1.9 - np.abs(alignment.user[user_idx] - alignment.reference[ref_idx])) / 1.3, 0, 1)
    reuse = np.bincount(user_idx, minlength=nu)[user_idx]
    tolerance = max(3, 2.5 * nr / nu)
    weights *= np.minimum(1, tolerance / reuse)
    supported = np.zeros(nr)
    np.maximum.at(supported, ref_idx, weights)
    worst_section = min(float(section.mean()) for section in np.array_split(supported, min(4, nr)))
    return float(supported.mean()), worst_section


def alignment_features(alignment, ref_shape, requested=FEATURES):
    if alignment is None:
        return dict.fromkeys(requested, 0.0)
    user, ref, path = alignment.user, alignment.reference, alignment.path
    # A zero-cost tie on a flat note can return redundant steps for identical melodies.
    if alignment.distance <= 1e-6 and len(user) == len(ref) and np.allclose(user, ref, atol=1e-6, rtol=0):
        return dict.fromkeys(requested, 0.0)
    ui, ri = path.T
    user_shape = shape_descriptors(user, requested)
    result = {}
    if "direction" in requested:
        user_sign = np.clip(user_shape["derivative"][ui] / 0.6, -1, 1)
        ref_sign = np.clip(ref_shape["derivative"][ri] / 0.6, -1, 1)
        result["direction"] = np.mean(np.abs(user_sign - ref_sign)) / 2
    if "derivative" in requested:
        result["derivative"] = np.minimum(np.abs(user_shape["derivative"][ui] - ref_shape["derivative"][ri]) / 3, 1).mean()
    if "range" in requested:
        result["range"] = min(1, abs(user_shape["range"] - ref_shape["range"]) / 4)
    if "turning" in requested:
        result["turning"] = turning_mismatch(user_shape["turning"], ref_shape["turning"], ui, ri, len(user), len(ref))
    if "warp" in requested:
        lag, excess = path_geometry(path, len(user), len(ref))
        result["warp"] = 0.65 * np.clip((lag - 0.10) / 0.35, 0, 1) + 0.35 * min(1, excess / 0.45)
    if "coverage" in requested:
        mean, worst = reference_coverage(alignment)
        result["coverage"] = 1 - 0.6 * mean - 0.4 * worst
    if "endpoints" in requested:
        result["endpoints"] = np.minimum(np.abs(user_shape["endpoints"] - ref_shape["endpoints"]) / 2.5, 1).mean()
    return {name: float(np.clip(value, 0, 1)) for name, value in result.items()}


def experimental_score(base, penalties, weights):
    return round(max(0.0, base - sum(weight * penalties[name] for name, weight in weights.items())), 1)
