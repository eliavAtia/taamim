"""Centralized configuration for production and legacy Moroccan cantillation scoring."""

from dataclasses import dataclass


@dataclass(frozen=True)
class ScoringConfig:
    """Immutable configuration controlling voiced gates, latency caps, shape weights, and thresholds."""

    min_voiced_frames: int = 15
    min_relative_voiced_ratio: float | None = None
    min_ref_for_relative_ratio: int = 15
    max_dtw_frames: int | None = 90
    coarse_shifts: tuple[float, ...] = (-0.5, 0.0, 0.5)
    exact_shifts: tuple[float, ...] = (-0.5, -0.25, 0.0, 0.25, 0.5)
    refine_step: float = 0.25
    use_coarse_to_fine: bool = True
    apply_shape_penalties: bool = True
    direction_weight: float = 24.0
    range_weight: float = 8.0
    warp_weight: float = 24.0
    max_warp_penalty: float = 12.0
    pass_threshold: float = 65.0
    excellent_threshold: float = 80.0


DEFAULT_SCORING_CONFIG = ScoringConfig()

LEGACY_V1_CONFIG = ScoringConfig(
    min_voiced_frames=5,
    min_relative_voiced_ratio=0.30,
    min_ref_for_relative_ratio=15,
    max_dtw_frames=None,
    use_coarse_to_fine=False,
    apply_shape_penalties=False,
    pass_threshold=75.0,
)
