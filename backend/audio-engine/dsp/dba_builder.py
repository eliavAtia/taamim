"""Build a single offline reference from DTW-aligned relative semitones."""

from dataclasses import dataclass
from typing import Any, Sequence

from fastdtw import fastdtw
import numpy as np


@dataclass(frozen=True)
class DBAParameters:
    max_iterations: int = 30
    tolerance: float = 0.01
    radius: int = 2
    outlier_floor: float = 2.5
    outlier_mad_factor: float = 4.5

    def __post_init__(self):
        if (self.max_iterations < 1 or self.radius < 1 or not np.isfinite(self.tolerance)
                or self.tolerance < 0 or not np.isfinite(self.outlier_floor) or self.outlier_floor <= 0
                or not np.isfinite(self.outlier_mad_factor) or self.outlier_mad_factor <= 0):
            raise ValueError("Invalid DBA parameters")


@dataclass(frozen=True)
class DBAResult:
    values: np.ndarray
    medoid_index: int
    anchor_index: int
    retained_indices: tuple[int, ...]
    mean_step_semis: tuple[float, ...]
    converged: bool


def _validated_sequences(contours):
    if len(contours) == 0:
        raise ValueError("DBA requires at least one contour")
    sequences = []
    for index, contour in enumerate(contours):
        try:
            values = np.asarray(contour, dtype=np.float64)
        except (TypeError, ValueError, OverflowError) as error:
            raise ValueError(f"Contour {index} must contain numeric semitones") from error
        if values.ndim != 1 or not values.size or not np.all(np.isfinite(values)):
            raise ValueError(f"Contour {index} must be a nonempty, finite semitone sequence")
        sequences.append(values)
    return sequences


def build_dba(
    contours: Sequence[Sequence[float]], parameters: DBAParameters = DBAParameters(),
) -> DBAResult:
    """Fit by DTW alignment, giving each rendition equal weight at each template frame."""
    sequences = _validated_sequences(contours)
    distances = np.zeros((len(sequences), len(sequences)))
    for right, sequence in enumerate(sequences):
        for left in range(right):
            cost, path = fastdtw(sequences[left], sequence, radius=parameters.radius)
            distances[left, right] = distances[right, left] = cost / len(path)
    medoid = int(np.argmin(np.sum(distances, axis=1)))
    from_medoid = distances[medoid]
    center = np.median(from_medoid)
    mad = np.median(np.abs(from_medoid - center))
    cutoff = center + max(parameters.outlier_floor, parameters.outlier_mad_factor * 1.4826 * mad)
    retained = tuple(int(index) for index in np.flatnonzero(from_medoid <= cutoff))

    # Use a real rendition near median length so the production voiced-frame timing stays meaningful.
    median_length = np.median([len(sequences[index]) for index in retained])
    anchor = min(retained, key=lambda index: (abs(len(sequences[index]) - median_length),
                                               distances[index, list(retained)].sum(), index))
    template = sequences[anchor].copy()
    if len(retained) == 1:
        return DBAResult(template, medoid, anchor, retained, (), True)

    steps = []
    for _ in range(parameters.max_iterations):
        contributions = []
        for index in retained:
            sequence = sequences[index]
            _, path = fastdtw(template, sequence, radius=parameters.radius)
            template_frames, source_frames = np.array(path).T
            totals = np.bincount(template_frames, weights=sequence[source_frames], minlength=len(template))
            contributions.append(totals / np.bincount(template_frames, minlength=len(template)))

        # Limit isolated aligned pitch errors while retaining ornaments shared by the renditions.
        aligned = np.asarray(contributions)
        center = np.median(aligned, axis=0)
        mad = np.median(np.abs(aligned - center), axis=0)
        radius = np.maximum(parameters.outlier_floor, parameters.outlier_mad_factor * 1.4826 * mad)
        updated = np.mean(np.clip(aligned, center - radius, center + radius), axis=0)
        steps.append(float(np.mean(np.abs(updated - template))))
        template = updated
        if steps[-1] <= parameters.tolerance:
            break
    return DBAResult(template, medoid, anchor, retained, tuple(steps), steps[-1] <= parameters.tolerance)


def voiced_semitones(contour: dict[str, Any]) -> list[float]:
    return [point["semitoneRel"] for point in contour["points"] if point["isVoiced"]]


def format_contour(result: DBAResult, anchor: dict[str, Any]) -> dict[str, Any]:
    """Preserve anchor timing and voiced mask, with a nominal tonic for compatibility."""
    if len(voiced_semitones(anchor)) != len(result.values):
        raise ValueError("Template and timing anchor must have the same voiced-frame count")
    tonic = 220.0
    values = iter(result.values)
    points = []
    for point in anchor["points"]:
        voiced = point["isVoiced"]
        semitone = float(next(values)) if voiced else 0.0
        points.append({"timestampMs": point["timestampMs"], "isVoiced": voiced,
                       "semitoneRel": semitone, "f0Hz": tonic * 2 ** (semitone / 12) if voiced else 0.0,
                       "confidence": 1.0 if voiced else 0.0})
    return {"tonicF0Hz": tonic, "durationMs": anchor["durationMs"],
            "sampleRate": anchor["sampleRate"], "points": points}
