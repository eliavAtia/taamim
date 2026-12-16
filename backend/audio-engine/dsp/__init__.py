"""
Ta'amim Audio DSP Engine
Moroccan Cantillation Pitch Extraction & Dynamic Time Warping (DTW)
"""

from .pitch_extractor import extract_pitch_contour
from .normalizer import normalize_to_semitones, compute_median_tonic
from .scoring_config import ScoringConfig, DEFAULT_SCORING_CONFIG, LEGACY_V1_CONFIG
from .dtw_matcher import (
    match_pitch_contours,
    match_pitch_against_variants,
    DTWResult,
)
from .reference_registry import (
    ReferenceRegistry,
    ReferenceRegistryBundle,
    PitchVariantTemplate,
    TeachingAudioRef,
)

__all__ = [
    "extract_pitch_contour",
    "normalize_to_semitones",
    "compute_median_tonic",
    "ScoringConfig",
    "DEFAULT_SCORING_CONFIG",
    "LEGACY_V1_CONFIG",
    "match_pitch_contours",
    "match_pitch_against_variants",
    "DTWResult",
    "ReferenceRegistry",
    "ReferenceRegistryBundle",
    "PitchVariantTemplate",
    "TeachingAudioRef",
]
