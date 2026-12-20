"""Moroccan cantillation Dynamic Time Warping (DTW) alignment and pedagogical scoring."""

from dataclasses import replace
import math
import re
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple
import unicodedata
import numpy as np
from fastdtw import fastdtw
from pydantic import BaseModel, Field
from scipy.spatial.distance import euclidean

from .normalizer import (
    normalize_pitch_points,
    smooth_semitone_contour,
    trim_unvoiced_points,
)
from .scoring_config import DEFAULT_SCORING_CONFIG, LEGACY_V1_CONFIG, ScoringConfig


TierName = Literal["excellent", "good", "retry"]
IssueName = Literal["too_short", "pitch", "direction", "range", "alignment"]
ChallengeMode = Literal["guided", "free_word"]

_SHORT_TROPE_TOKENS = frozenset({
    "atnah",
    "zakef-katan",
    "zaqef-qaton",
    "zakef_katon",
    "maarich",
    "tarha",
    "pasek",
    "paseq",
    "yetiv",
    "אתנח",
    "זקף קטון",
    "זקף קטן",
    "זקף-קטון",
    "זקף-קטן",
    "מאריך",
    "טרחא",
    "תרחא",
    "פסק",
    "פסיק",
    "יתיב",
})


def compute_effective_min_voiced_frames(
    config_min_voiced_frames: int,
    ref_voiced_count: int,
) -> int:
    """Cap minimum voiced frames for short references without lowering normal/long trope guards."""
    if ref_voiced_count <= 0:
        return config_min_voiced_frames
    return min(config_min_voiced_frames, max(6, math.ceil(ref_voiced_count * 0.50)))


def is_short_trope(trope_id: Optional[str]) -> bool:
    """Return True if a trope identifier/name maps to a short-duration motif."""
    if not trope_id:
        return False
    cleaned = unicodedata.normalize("NFC", str(trope_id).strip())
    stripped = re.sub(r"[\u0591-\u05C7]", "", cleaned)
    lowered = stripped.lower()
    if lowered.startswith("seed-taam-"):
        lowered = lowered[len("seed-taam-"):]
    hyphenated = re.sub(r"[\s_]+", "-", lowered)
    return (
        stripped in _SHORT_TROPE_TOKENS
        or lowered in _SHORT_TROPE_TOKENS
        or hyphenated in _SHORT_TROPE_TOKENS
    )


class DTWResult(BaseModel):
    """Backward-compatible DTW scoring result with tiered pedagogical metadata."""

    dtwDistance: float
    accuracyScore: float
    rawDtwScore: float
    pitchAccuracy: float
    timingAccuracy: float
    isPassed: bool
    tier: TierName
    feedbackTier: TierName
    challengeMode: Optional[ChallengeMode] = None
    primaryIssue: Optional[IssueName] = None
    refinementHintHebrew: Optional[str] = None
    penalties: Dict[str, float] = Field(
        default_factory=lambda: {"direction": 0.0, "range": 0.0, "warp": 0.0, "rawWarp": 0.0}
    )
    matchedVariantIndex: int = 0
    matchedVariantId: Optional[str] = None
    feedbackHebrew: str


def pitch_accuracy_from_distance(normalized_distance: float) -> float:
    """Map average semitone error to the calibrated Moroccan cantillation pitch score."""
    distance_anchors = np.array([0.0, 0.4, 0.75, 1.0, 1.3, 1.8, 2.5, 4.0])
    score_anchors = np.array([100.0, 97.0, 91.0, 82.0, 70.0, 55.0, 35.0, 0.0])
    return float(
        np.interp(
            max(0.0, normalized_distance),
            distance_anchors,
            score_anchors,
        )
    )


def timing_accuracy_from_ratio(duration_ratio: float) -> float:
    """Map active duration ratio to a tempo-forgiving timing score."""
    ratio_anchors = np.array([0.0, 0.15, 0.35, 0.55, 0.75, 1.0])
    score_anchors = np.array([0.0, 25.0, 65.0, 88.0, 100.0, 100.0])
    clamped_ratio = max(0.0, min(1.0, float(duration_ratio)))
    return float(np.interp(clamped_ratio, ratio_anchors, score_anchors))


def _active_duration_ratio(
    user_trimmed: List[Dict[str, Any]],
    ref_trimmed: List[Dict[str, Any]],
    user_voiced_count: int,
    ref_voiced_count: int,
) -> float:
    """Computes duration ratio from active timestamp spans, falling back to voiced frame counts."""
    user_span = (
        float(user_trimmed[-1].get("timestampMs", 0) or 0)
        - float(user_trimmed[0].get("timestampMs", 0) or 0)
    )
    ref_span = (
        float(ref_trimmed[-1].get("timestampMs", 0) or 0)
        - float(ref_trimmed[0].get("timestampMs", 0) or 0)
    )
    if user_span > 0 and ref_span > 0:
        return min(user_span, ref_span) / max(user_span, ref_span)
    return min(user_voiced_count, ref_voiced_count) / max(user_voiced_count, ref_voiced_count)


def downsample_contour(values: np.ndarray, max_frames: int | None) -> np.ndarray:
    """Uniformly downsample contours longer than max_frames before FastDTW alignment."""
    arr = np.asarray(values, dtype=np.float32)
    if max_frames is None or max_frames <= 1 or len(arr) <= max_frames:
        return arr
    x_old = np.arange(len(arr), dtype=np.float64)
    x_new = np.linspace(0.0, float(len(arr) - 1), max_frames, dtype=np.float64)
    return np.interp(x_new, x_old, arr).astype(np.float32)


def _coarse_to_fine_dtw(
    user_seq: np.ndarray,
    ref_seq: np.ndarray,
    config: ScoringConfig,
) -> Tuple[float, List[Tuple[int, int]], float]:
    """Run either 4-pass coarse-to-fine or 5-pass exact tonic shift DTW search."""

    def _run_shift(shift: float) -> Tuple[float, List[Tuple[int, int]], float]:
        distance, path = fastdtw(user_seq + shift, ref_seq, dist=euclidean)
        return float(distance) / len(path), path, shift

    if not config.use_coarse_to_fine:
        candidates = [_run_shift(shift) for shift in config.exact_shifts]
        return min(candidates, key=lambda item: item[0])

    coarse = {shift: _run_shift(shift) for shift in config.coarse_shifts}
    best_coarse = min(coarse, key=lambda shift: coarse[shift][0])

    if coarse[best_coarse][0] > 1e-6:
        if best_coarse == config.coarse_shifts[0]:
            fine_shift = best_coarse + config.refine_step
        elif best_coarse == config.coarse_shifts[-1]:
            fine_shift = best_coarse - config.refine_step
        else:
            left_cost = coarse[config.coarse_shifts[0]][0]
            right_cost = coarse[config.coarse_shifts[-1]][0]
            fine_shift = (
                best_coarse - config.refine_step
                if left_cost <= right_cost
                else best_coarse + config.refine_step
            )
        if fine_shift not in coarse:
            coarse[fine_shift] = _run_shift(fine_shift)

    return min(coarse.values(), key=lambda item: item[0])


def _contour_deltas(values: np.ndarray) -> np.ndarray:
    """Compare pitch changes over matched phrase fractions across vocal tempos."""
    frames = np.arange(len(values))
    lag = max(1, round(0.04 * len(values)))
    return values[np.minimum(frames + lag, len(values) - 1)] - values[np.maximum(frames - lag, 0)]


def _contour_span(values: np.ndarray) -> float:
    low, high = np.quantile(values, (0.05, 0.95))
    return float(high - low)


def compute_shape_penalties(
    user_shifted: np.ndarray,
    ref_arr: np.ndarray,
    path: Sequence[Tuple[int, int]],
    normalized_distance: float,
    config: ScoringConfig,
) -> Dict[str, float]:
    """Compute unrounded validated Phase 4 shape and capped alignment distortion penalties."""
    zero = {"direction": 0.0, "range": 0.0, "warp": 0.0, "rawWarp": 0.0}
    if not path or not config.apply_shape_penalties:
        return zero
    if normalized_distance <= 1e-6 and len(user_shifted) == len(ref_arr) and np.allclose(
        user_shifted, ref_arr, atol=1e-6, rtol=0
    ):
        return zero

    path_arr = np.asarray(path, dtype=int)
    ui, ri = path_arr[:, 0], path_arr[:, 1]
    u_deltas = _contour_deltas(user_shifted)
    r_deltas = _contour_deltas(ref_arr)

    u_sign = np.clip(u_deltas[ui] / 0.6, -1.0, 1.0)
    r_sign = np.clip(r_deltas[ri] / 0.6, -1.0, 1.0)
    direction_err = float(np.clip(np.mean(np.abs(u_sign - r_sign)) / 2.0, 0.0, 1.0))

    range_err = float(
        np.clip(abs(_contour_span(user_shifted) - _contour_span(ref_arr)) / 4.0, 0.0, 1.0)
    )

    nu, nr = len(user_shifted), len(ref_arr)
    lag = np.abs(ui / max(1, nu - 1) - ri / max(1, nr - 1))
    lag_p90 = float(np.quantile(lag, 0.9))
    excess = (len(path_arr) - max(nu, nr)) / max(1, min(nu, nr))
    warp_err = float(
        np.clip(
            0.65 * np.clip((lag_p90 - 0.10) / 0.35, 0.0, 1.0)
            + 0.35 * min(1.0, excess / 0.45),
            0.0,
            1.0,
        )
    )

    raw_warp = config.warp_weight * warp_err
    return {
        "direction": config.direction_weight * direction_err,
        "range": config.range_weight * range_err,
        "warp": min(config.max_warp_penalty, raw_warp),
        "rawWarp": raw_warp,
    }


def _select_primary_issue(
    pitch_accuracy: float,
    timing_factor: float,
    penalties: Dict[str, float],
    user_range: float,
    ref_range: float,
) -> Tuple[IssueName, float]:
    pitch_loss = max(0.0, 100.0 - pitch_accuracy)
    dir_p = penalties["direction"]
    rng_p = penalties["range"]
    align_loss = penalties["warp"] + max(0.0, pitch_accuracy * (1.0 - timing_factor))

    if ref_range >= 2.0 and user_range < 0.5:
        return "range", max(rng_p, 10.0)
    if dir_p >= 8.0 and dir_p >= pitch_loss * 0.45:
        return "direction", dir_p
    if align_loss >= 10.0 and align_loss >= pitch_loss * 0.55:
        return "alignment", align_loss
    if rng_p >= 5.0 and rng_p >= max(dir_p, penalties["warp"]) and pitch_loss < 25.0:
        return "range", rng_p

    weighted: Dict[IssueName, float] = {
        "pitch": pitch_loss,
        "direction": dir_p * 1.5,
        "alignment": align_loss * 1.25,
        "range": rng_p * 2.0,
    }
    dominant = max(weighted, key=weighted.get)
    max_raw = max(pitch_loss, dir_p, rng_p, align_loss)
    return dominant, max_raw


def _build_tiered_feedback(
    overall_score: float,
    pitch_accuracy: float,
    timing_factor: float,
    penalties: Dict[str, float],
    user_range: float,
    ref_range: float,
    threshold: float,
    config: ScoringConfig,
    challenge_mode: ChallengeMode = "guided",
    trope_id: Optional[str] = None,
) -> Tuple[TierName, Optional[IssueName], Optional[str], str]:
    """Generate tiered Hebrew feedback, optional refinement hint, and primary error reason."""
    if overall_score >= config.excellent_threshold:
        feedback = (
            "מצוין! סלסול מרוקאי מדויק ומלוטש להפליא!"
            if overall_score >= 90.0
            else "יפה מאוד! הנגינה נכונה והסלסול יושב היטב על הטעם."
        )
        return "excellent", None, None, feedback

    dominant, max_raw = _select_primary_issue(
        pitch_accuracy, timing_factor, penalties, user_range, ref_range
    )

    if challenge_mode == "free_word":
        alignment_hint = (
            "בטעם קצר זה כדאי לבחור מילה בת 2–4 הברות ולהלביש את הסלסול על ההברה המוטעמת."
            if is_short_trope(trope_id)
            else "באתגר המילה החופשית כדאי לבחור מילה בת 2–4 הברות ולסיים את הסלסול על ההברה המרכזית."
        )
        good_hints: Dict[IssueName, str] = {
            "direction": "שים לב לשמור על כיוון העליות והירידות של הטעם על המילה שבחרת.",
            "range": "הדגש מעט יותר את המרווחים המלודיים במילה שבחרת.",
            "alignment": alignment_hint,
            "pitch": "כדאי לדייק מעט יותר בתבנית הגבהים של הטעם על המילה.",
        }
        retry_hints: Dict[IssueName, str] = {
            "direction": "הקפד על כיוון העלייה והירידה של הטעם על ההברות של המילה שבחרת.",
            "range": "הרחב את המרווחים המלודיים על ההברה המוטעמת במילה שבחרת.",
            "alignment": alignment_hint,
            "pitch": "במילה חופשית שים לב לשמור על התבנית המלודית של הטעם גם כשהמילה שונה.",
        }
        retry_messages: Dict[IssueName, str] = {
            "direction": "כיוון המנגינה במילה שבחרת שונה ממבנה הטעם. נסה לעקוב אחר העליות והירידות.",
            "range": "המנעד במילה שבחרת שטוח מדי. נסה להדגיש את השיא והסיום של הטעם.",
            "alignment": "חלק מהסלסול במילה החופשית התארך או נקטע. שים לב לחלוקת ההברות.",
            "pitch": "תבנית הגובה של הטעם עדיין אינה מדויקת במילה שבחרת. נסה לשיר שוב.",
        }
    else:
        good_hints = {
            "direction": "שים לב לכיוון העליות והירידות במהלך הסלסול.",
            "range": "הדגש מעט יותר את המרווחים בין הצליל הגבוה לנמוך.",
            "alignment": "הקפד להשלים את סיום הטעם בקצב יציב.",
            "pitch": "כדאי לדייק מעט יותר בגובה הצלילים מול החזן.",
        }
        retry_messages = {
            "direction": "כיוון המנגינה הפוך או שונה מהטעם. האזן שוב לעליות ולירידות של החזן.",
            "range": "השירה שטוחה מדי או חסרת מנעד. נסה להדגיש את הגבהים והירידות של הטעם.",
            "alignment": "הטעם לא הושלם או שהתזמון אינו תואם את המבנה. שים לב לפתיחה ולסיום של החזן.",
            "pitch": "גובה הצלילים אינו תואם את הטעם המרוקאי. האזן שוב לחזן ונסה לשיר אחריו במדויק.",
        }
        retry_hints = {
            "direction": "התחל והמשך באותו כיוון עלייה וירידה כמו בחזן.",
            "range": "הרחב מעט את ההבדל בין הצלילים הגבוהים לנמוכים.",
            "alignment": "שמור על קצב אחיד והשלם את סיום הטעם במלואו.",
            "pitch": "האזן לצליל הפתיחה של החזן וכוון אליו לפני המשך השירה.",
        }

    if overall_score >= threshold:
        if max_raw >= 5.0 and dominant in good_hints:
            hint = good_hints[dominant]
            return "good", dominant, hint, f"כל הכבוד, עברת בהצלחה! {hint}"
        return "good", None, None, "כל הכבוד! הנגינה טובה ועברת את הטעם בהצלחה."

    return "retry", dominant, retry_hints[dominant], retry_messages[dominant]


def _insufficient_voice_result(feedback: str) -> Dict[str, Any]:
    return {
        "dtwDistance": 999.0,
        "accuracyScore": 0.0,
        "rawDtwScore": 0.0,
        "pitchAccuracy": 0.0,
        "timingAccuracy": 0.0,
        "isPassed": False,
        "tier": "retry",
        "feedbackTier": "retry",
        "primaryIssue": "too_short",
        "refinementHintHebrew": "נסה לשיר את הטעם במלואו ובקול ברור קרוב יותר למיקרופון.",
        "penalties": {"direction": 0.0, "range": 0.0, "warp": 0.0, "rawWarp": 0.0},
        "matchedVariantIndex": 0,
        "matchedVariantId": None,
        "feedbackHebrew": feedback,
    }


def match_pitch_contours(
    user_points: List[Dict[str, Any]],
    reference_points: List[Dict[str, Any]],
    user_tonic_f0: float | None = None,
    reference_tonic_f0: float | None = None,
    pass_threshold: float = DEFAULT_SCORING_CONFIG.pass_threshold,
    config: ScoringConfig = DEFAULT_SCORING_CONFIG,
    challenge_mode: ChallengeMode = "guided",
    trope_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Compares user and reference semitone contours using DTW, shape penalties, and tiered feedback.
    """
    effective_config = config
    if challenge_mode == "free_word":
        effective_config = replace(
            config,
            min_voiced_frames=max(15, config.min_voiced_frames),
            min_relative_voiced_ratio=None,
            max_warp_penalty=min(12.0, config.max_warp_penalty),
            apply_shape_penalties=True,
        )

    threshold = (
        effective_config.pass_threshold
        if effective_config is not DEFAULT_SCORING_CONFIG
        and pass_threshold == DEFAULT_SCORING_CONFIG.pass_threshold
        else pass_threshold
    )

    user_points = trim_unvoiced_points(normalize_pitch_points(user_points, user_tonic_f0))
    reference_points = trim_unvoiced_points(
        normalize_pitch_points(reference_points, reference_tonic_f0)
    )

    user_voiced = [p["semitoneRel"] for p in user_points if p.get("isVoiced", True)]
    ref_voiced = [p["semitoneRel"] for p in reference_points if p.get("isVoiced", True)]
    effective_min_voiced = compute_effective_min_voiced_frames(
        effective_config.min_voiced_frames,
        len(ref_voiced),
    )

    if len(user_voiced) < effective_min_voiced or len(ref_voiced) == 0:
        insufficient = _insufficient_voice_result(
            "לא זוהה קול ברור או מספק. נסה לשיר את הטעם במלואו קרוב יותר למיקרופון."
        )
        if challenge_mode == "free_word":
            insufficient["challengeMode"] = "free_word"
        return insufficient

    if (
        effective_config.min_relative_voiced_ratio is not None
        and len(ref_voiced) >= effective_config.min_ref_for_relative_ratio
        and len(user_voiced) < len(ref_voiced) * effective_config.min_relative_voiced_ratio
    ):
        return _insufficient_voice_result(
            "ההקלטה קצרה מדי או לא ברורה. נסה לשיר את הטעם במלואו."
        )

    user_window = 5 if len(user_voiced) >= 12 else 3
    ref_window = 5 if len(ref_voiced) >= 12 else 3
    user_smoothed = (
        smooth_semitone_contour(user_voiced, window_size=user_window)
        if len(user_voiced) >= 5
        else np.asarray(user_voiced, dtype=np.float32)
    )
    ref_smoothed = (
        smooth_semitone_contour(ref_voiced, window_size=ref_window)
        if len(ref_voiced) >= 5
        else np.asarray(ref_voiced, dtype=np.float32)
    )

    user_arr = downsample_contour(user_smoothed, effective_config.max_dtw_frames)
    ref_arr = downsample_contour(ref_smoothed, effective_config.max_dtw_frames)

    normalized_distance, best_path, best_shift = _coarse_to_fine_dtw(
        user_arr.reshape(-1, 1),
        ref_arr.reshape(-1, 1),
        effective_config,
    )

    pitch_accuracy = pitch_accuracy_from_distance(normalized_distance)

    # Penalize choppy spoken speech (< 45% voiced) while allowing consonant stops in singing.
    voiced_density = len(user_voiced) / max(1, len(user_points))
    if len(user_points) >= 12 and voiced_density < 0.45:
        pitch_accuracy *= max(0.55, voiced_density / 0.45)

    # Penalize erratic pitch jitter compared to smooth cantor singing.
    if len(user_arr) >= 6 and len(ref_arr) >= 6:
        user_volatility = float(np.mean(np.abs(np.diff(user_arr))))
        ref_volatility = float(np.mean(np.abs(np.diff(ref_arr))))
        volatility_cap = max(0.85, ref_volatility * 3.0)
        if user_volatility > volatility_cap:
            excess_ratio = min(1.0, (user_volatility - volatility_cap) / 1.5)
            pitch_accuracy *= 1.0 - 0.35 * excess_ratio

    # Penalize flat monotone singing or uncorrelated melodies.
    ref_range = float(np.max(ref_arr) - np.min(ref_arr))
    user_range = float(np.max(user_arr) - np.min(user_arr))
    if ref_range >= 2.0 and user_range < 0.5:
        pitch_accuracy = min(pitch_accuracy, 55.0)
    elif normalized_distance > 0.65 and len(best_path) >= 6 and float(np.std(ref_arr)) >= 0.85:
        u_aligned = np.array([user_arr[i] + best_shift for i, _ in best_path], dtype=np.float32)
        r_aligned = np.array([ref_arr[j] for _, j in best_path], dtype=np.float32)
        if float(np.std(u_aligned)) > 1e-4 and float(np.std(r_aligned)) > 1e-4:
            corr = float(np.corrcoef(u_aligned, r_aligned)[0, 1])
            if np.isfinite(corr) and corr < 0.35:
                pitch_accuracy *= 0.55 + 0.45 * (max(0.0, corr) / 0.35)

    duration_ratio = min(len(user_voiced), len(ref_voiced)) / max(
        len(user_voiced), len(ref_voiced)
    )
    timing_accuracy = round(timing_accuracy_from_ratio(duration_ratio), 1)
    timing_factor = 0.65 + 0.35 * (timing_accuracy / 100.0)
    raw_dtw_score = round(pitch_accuracy * timing_factor, 1)

    raw_penalties = compute_shape_penalties(
        (user_arr + best_shift).astype(np.float32),
        ref_arr,
        best_path,
        normalized_distance,
        effective_config,
    )
    total_shape_penalty = (
        raw_penalties["direction"] + raw_penalties["range"] + raw_penalties["warp"]
    )
    overall_score = round(max(0.0, raw_dtw_score - total_shape_penalty), 1)
    is_passed = overall_score >= threshold

    tier, primary_issue, refinement_hint, feedback = _build_tiered_feedback(
        overall_score,
        pitch_accuracy,
        timing_factor,
        raw_penalties,
        user_range,
        ref_range,
        threshold,
        effective_config,
        challenge_mode=challenge_mode,
        trope_id=trope_id,
    )

    payload: Dict[str, Any] = {
        "dtwDistance": round(float(normalized_distance), 3),
        "accuracyScore": overall_score,
        "rawDtwScore": raw_dtw_score,
        "pitchAccuracy": round(pitch_accuracy, 1),
        "timingAccuracy": timing_accuracy,
        "isPassed": is_passed,
        "tier": tier,
        "feedbackTier": tier,
        "primaryIssue": primary_issue,
        "refinementHintHebrew": refinement_hint,
        "penalties": {key: round(val, 2) for key, val in raw_penalties.items()},
        "matchedVariantIndex": 0,
        "matchedVariantId": None,
        "feedbackHebrew": feedback,
    }
    if challenge_mode == "free_word":
        payload["challengeMode"] = "free_word"
    return payload


def _unpack_variant(
    variant: Any,
    default_reference_tonic_f0: float | None,
) -> Tuple[List[Dict[str, Any]], float | None, Optional[str]]:
    if isinstance(variant, dict):
        points = variant.get("points") or []
        tonic = variant.get("tonicF0Hz") or variant.get("referenceTonicF0") or default_reference_tonic_f0
        variant_id = variant.get("id") or variant.get("variantId") or variant.get("segmentId")
        return points, tonic, str(variant_id) if variant_id is not None else None
    if isinstance(variant, list):
        return variant, default_reference_tonic_f0, None
    return [], default_reference_tonic_f0, None


def match_pitch_against_variants(
    user_points: List[Dict[str, Any]],
    reference_variants: Sequence[Any],
    user_tonic_f0: float | None = None,
    default_reference_tonic_f0: float | None = None,
    pass_threshold: float = DEFAULT_SCORING_CONFIG.pass_threshold,
    config: ScoringConfig = DEFAULT_SCORING_CONFIG,
    challenge_mode: ChallengeMode = "guided",
    trope_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Evaluate user points against multiple approved variants and return the best score."""
    threshold = (
        config.pass_threshold
        if config is not DEFAULT_SCORING_CONFIG and pass_threshold == DEFAULT_SCORING_CONFIG.pass_threshold
        else pass_threshold
    )
    results: List[Dict[str, Any]] = []
    for index, variant in enumerate(reference_variants):
        ref_points, ref_tonic, variant_id = _unpack_variant(variant, default_reference_tonic_f0)
        if not ref_points:
            continue
        candidate = match_pitch_contours(
            user_points,
            ref_points,
            user_tonic_f0=user_tonic_f0,
            reference_tonic_f0=ref_tonic,
            pass_threshold=threshold,
            config=config,
            challenge_mode=challenge_mode,
            trope_id=trope_id,
        )
        candidate["matchedVariantIndex"] = index
        candidate["matchedVariantId"] = variant_id
        results.append(candidate)

    if not results:
        return match_pitch_contours(
            user_points,
            [],
            user_tonic_f0=user_tonic_f0,
            reference_tonic_f0=default_reference_tonic_f0,
            pass_threshold=threshold,
            config=config,
            challenge_mode=challenge_mode,
            trope_id=trope_id,
        )

    return max(
        results,
        key=lambda item: (
            item["accuracyScore"],
            item["rawDtwScore"],
            -item["dtwDistance"],
            -item["matchedVariantIndex"],
        ),
    )


__all__ = [
    "ChallengeMode",
    "DTWResult",
    "ScoringConfig",
    "DEFAULT_SCORING_CONFIG",
    "LEGACY_V1_CONFIG",
    "compute_effective_min_voiced_frames",
    "is_short_trope",
    "pitch_accuracy_from_distance",
    "timing_accuracy_from_ratio",
    "downsample_contour",
    "compute_shape_penalties",
    "match_pitch_contours",
    "match_pitch_against_variants",
]
