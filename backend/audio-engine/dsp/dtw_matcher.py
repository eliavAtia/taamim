import numpy as np
from fastdtw import fastdtw
from scipy.spatial.distance import euclidean
from typing import Dict, Any, List
from pydantic import BaseModel
from .normalizer import (
    normalize_pitch_points,
    smooth_semitone_contour,
    trim_unvoiced_points,
)

class DTWResult(BaseModel):
    dtwDistance: float
    accuracyScore: float
    pitchAccuracy: float
    timingAccuracy: float
    isPassed: bool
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


def match_pitch_contours(
    user_points: List[Dict[str, Any]],
    reference_points: List[Dict[str, Any]],
    user_tonic_f0: float | None = None,
    reference_tonic_f0: float | None = None,
    pass_threshold: float = 75.0,
) -> Dict[str, Any]:
    """
    Performs Dynamic Time Warping (DTW) between user relative semitone sequence
    and Cantor reference sequence.
    """
    # Normalize each voice around its own tonic and strip leading/trailing silence before DTW.
    user_points = trim_unvoiced_points(normalize_pitch_points(user_points, user_tonic_f0))
    reference_points = trim_unvoiced_points(
        normalize_pitch_points(reference_points, reference_tonic_f0)
    )

    # Filter voiced frames for pure melodic comparison
    user_voiced = [p["semitoneRel"] for p in user_points if p.get("isVoiced", True)]
    ref_voiced = [p["semitoneRel"] for p in reference_points if p.get("isVoiced", True)]

    if len(user_voiced) < 5 or len(ref_voiced) == 0:
        return {
            "dtwDistance": 999.0,
            "accuracyScore": 0.0,
            "pitchAccuracy": 0.0,
            "timingAccuracy": 0.0,
            "isPassed": False,
            "feedbackHebrew": "לא זוהה קול ברור. נסה לשיר שוב קרוב יותר למיקרופון.",
        }

    if len(ref_voiced) >= 15 and len(user_voiced) < len(ref_voiced) * 0.30:
        return {
            "dtwDistance": 999.0,
            "accuracyScore": 0.0,
            "pitchAccuracy": 0.0,
            "timingAccuracy": 0.0,
            "isPassed": False,
            "feedbackHebrew": "ההקלטה קצרה מדי או לא ברורה. נסה לשיר את הטעם במלואו.",
        }

    user_window = 5 if len(user_voiced) >= 12 else 3
    ref_window = 5 if len(ref_voiced) >= 12 else 3
    user_arr = (
        smooth_semitone_contour(user_voiced, window_size=user_window)
        if len(user_voiced) >= 5
        else np.asarray(user_voiced, dtype=np.float32)
    )
    ref_arr = (
        smooth_semitone_contour(ref_voiced, window_size=ref_window)
        if len(ref_voiced) >= 5
        else np.asarray(ref_voiced, dtype=np.float32)
    )

    user_seq = user_arr.reshape(-1, 1)
    ref_seq = ref_arr.reshape(-1, 1)

    # Search small semitone shifts to compensate for tonic drift on short phrases
    best_distance: float | None = None
    best_path: List[tuple[int, int]] = []
    best_shift = 0.0
    for shift in (-0.5, -0.25, 0.0, 0.25, 0.5):
        distance, path = fastdtw(user_seq + shift, ref_seq, dist=euclidean)
        candidate = distance / len(path)
        if best_distance is None or candidate < best_distance:
            best_distance = candidate
            best_path = path
            best_shift = shift

    normalized_distance = float(best_distance or 0.0)

    # Calibrated Moroccan cantillation pitch mapping
    pitch_accuracy = pitch_accuracy_from_distance(normalized_distance)

    # Penalize very choppy spoken speech (< 45% voiced) while allowing consonant stops in singing
    voiced_density = len(user_voiced) / max(1, len(user_points))
    if len(user_points) >= 12 and voiced_density < 0.45:
        pitch_accuracy *= max(0.55, voiced_density / 0.45)

    # Penalize excessive erratic pitch jitter/jumps compared to smooth cantor singing
    if len(user_arr) >= 6 and len(ref_arr) >= 6:
        user_volatility = float(np.mean(np.abs(np.diff(user_arr))))
        ref_volatility = float(np.mean(np.abs(np.diff(ref_arr))))
        if user_volatility > max(0.85, ref_volatility * 3.0):
            excess_ratio = min(1.0, (user_volatility - max(0.85, ref_volatility * 3.0)) / 1.5)
            pitch_accuracy *= 1.0 - 0.35 * excess_ratio

    # Penalize flat monotone noise or uncorrelated melodies (skip corr when already close or flat ref)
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
                corr_factor = 0.55 + 0.45 * (max(0.0, corr) / 0.35)
                pitch_accuracy *= corr_factor

    # Active voiced-frame duration ratio prevents stray clicks from faking full length
    duration_ratio = min(len(user_voiced), len(ref_voiced)) / max(
        len(user_voiced), len(ref_voiced)
    )
    timing_accuracy = round(timing_accuracy_from_ratio(duration_ratio), 1)

    # Zero penalty when duration_ratio >= 0.75 (timing_accuracy == 100), real penalty when far off
    timing_factor = 0.65 + 0.35 * (timing_accuracy / 100.0)
    overall_score = round(pitch_accuracy * timing_factor, 1)
    is_passed = overall_score >= pass_threshold

    # Formulate Hebrew feedback based on Moroccan cantillation performance
    if overall_score >= 90:
        feedback = "מצוין! סלסול מרוקאי מדויק ומלוטש להפליא!"
    elif overall_score >= 80:
        feedback = "יפה מאוד! הנגינה נכונה והסלסול יושב היטב על הטעם."
    elif overall_score >= 70:
        feedback = "כמעט שם! שים לב להדגשת העלייה או הירידה בסיום הטעם."
    elif overall_score >= 50:
        feedback = "יש דיוק חלקי. האזן שוב לביצוע של החזן ונסה לשמור על גובה יציב."
    else:
        feedback = "לא נורא, כל התחלה קשה! הקשב שוב לקו המלודי ונסה לחזור אחריו במדויק."

    return {
        "dtwDistance": round(float(normalized_distance), 3),
        "accuracyScore": overall_score,
        "pitchAccuracy": round(pitch_accuracy, 1),
        "timingAccuracy": timing_accuracy,
        "isPassed": is_passed,
        "feedbackHebrew": feedback,
    }
