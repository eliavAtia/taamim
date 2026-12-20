import asyncio
import json
from pathlib import Path
from time import perf_counter
import unittest
from unittest.mock import patch

import numpy as np

from dsp.dtw_matcher import (
    DEFAULT_SCORING_CONFIG,
    DTWResult,
    _select_primary_issue,
    compute_effective_min_voiced_frames,
    fastdtw as real_fastdtw,
    is_short_trope,
    match_pitch_against_variants,
    match_pitch_contours,
    pitch_accuracy_from_distance,
    timing_accuracy_from_ratio,
)
from dsp.normalizer import compute_median_tonic
from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.common import read_json
from main import app


ENGINE_DIR = Path(__file__).resolve().parents[1]
FROZEN_PATH = ENGINE_DIR / "experiments" / "dba_output" / "phase3" / "frozen.json"
IND_SEG_PATH = ENGINE_DIR / "experiments" / "dba_output" / "phase3" / "independent" / "independent-segmentation.json"


async def _asgi_request(method: str, path: str, payload=None):
    body = json.dumps(payload).encode("utf-8") if payload is not None else b""
    headers = [(b"host", b"127.0.0.1"), (b"content-type", b"application/json")]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": headers,
        "client": ("127.0.0.1", 0),
        "server": ("127.0.0.1", 8000),
    }
    sent_body = False
    status = 500
    chunks = []

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal status
        if message["type"] == "http.response.start":
            status = message["status"]
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await app(scope, receive, send)
    raw = b"".join(chunks)
    return status, json.loads(raw.decode("utf-8")) if raw else {}


def make_points(
    semitones,
    *,
    tonic_hz: float = 150.0,
    step_ms: float = 23.0,
    start_ms: float = 0.0,
    is_voiced: bool = True,
):
    return [
        {
            "timestampMs": int(round(start_ms + idx * step_ms)),
            "f0Hz": float(tonic_hz * (2.0 ** (float(st) / 12.0))) if is_voiced else 0.0,
            "semitoneRel": float(st) if is_voiced else 0.0,
            "isVoiced": is_voiced,
        }
        for idx, st in enumerate(semitones)
    ]


class DspPipelineTests(unittest.TestCase):
    def test_pitch_score_matches_calibrated_semitone_anchors(self):
        expected_scores = {
            0.0: 100.0,
            0.4: 97.0,
            0.75: 91.0,
            1.0: 82.0,
            1.3: 70.0,
            1.8: 55.0,
            2.5: 35.0,
            4.0: 0.0,
        }

        for distance, expected_score in expected_scores.items():
            with self.subTest(distance=distance):
                self.assertEqual(
                    pitch_accuracy_from_distance(distance),
                    expected_score,
                )

    def test_pitch_score_interpolates_between_anchors(self):
        self.assertEqual(pitch_accuracy_from_distance(0.2), 98.5)
        self.assertEqual(pitch_accuracy_from_distance(1.15), 76.0)
        self.assertEqual(pitch_accuracy_from_distance(3.25), 17.5)
        self.assertEqual(pitch_accuracy_from_distance(6.0), 0.0)

    def test_timing_accuracy_is_forgiving_to_natural_tempo_variations(self):
        self.assertEqual(timing_accuracy_from_ratio(1.0), 100.0)
        self.assertEqual(timing_accuracy_from_ratio(0.8), 100.0)
        self.assertEqual(timing_accuracy_from_ratio(0.75), 100.0)
        self.assertEqual(timing_accuracy_from_ratio(0.55), 88.0)
        self.assertEqual(timing_accuracy_from_ratio(0.35), 65.0)
        self.assertEqual(timing_accuracy_from_ratio(0.0), 0.0)

    def test_cantillation_vibrato_tonic_drift_silence_and_tempo_variation_scores_over_90(self):
        base_shape = np.interp(
            np.linspace(0.0, 1.0, 28),
            [0.0, 0.15, 0.35, 0.55, 0.72, 0.88, 1.0],
            [0.0, 0.8, 2.6, 2.0, 0.8, -1.0, 0.0],
        )
        ref_points = make_points(base_shape, tonic_hz=150.0, step_ms=40.0)

        vibrato = np.array([0.15 if idx % 2 == 0 else -0.15 for idx in range(len(base_shape))])
        user_active = make_points(
            base_shape + 0.35 + vibrato,
            tonic_hz=150.0,
            step_ms=50.0,
            start_ms=300.0,
        )
        silent_prefix = [
            {"timestampMs": 0, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
            {"timestampMs": 150, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
        ]
        silent_suffix = [
            {"timestampMs": 1900, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
        ]

        result = match_pitch_contours(
            silent_prefix + user_active + silent_suffix,
            ref_points,
        )

        self.assertGreater(result["accuracyScore"], 90.0)
        self.assertGreaterEqual(result["rawDtwScore"], result["accuracyScore"])
        self.assertTrue(result["isPassed"])
        self.assertEqual(result["tier"], "excellent")
        self.assertIsNone(result["primaryIssue"])

    def test_good_learner_rendition_scores_in_pass_range_with_tier_metadata(self):
        ref_shape = np.interp(
            np.linspace(0.0, 1.0, 26),
            [0.0, 0.25, 0.5, 0.75, 1.0],
            [0.0, 0.2, 4.0, 0.5, 0.0],
        )
        learner_shape = np.interp(
            np.linspace(0.0, 1.0, 24),
            [0.0, 0.25, 0.5, 0.75, 1.0],
            [0.0, 0.1, 2.1, 0.3, 0.0],
        )
        ref_points = make_points(ref_shape, tonic_hz=150.0, step_ms=40.0)
        learner_points = make_points(learner_shape, tonic_hz=150.0, step_ms=44.0)

        result = match_pitch_contours(learner_points, ref_points)

        self.assertGreaterEqual(result["accuracyScore"], 65.0)
        self.assertLessEqual(result["accuracyScore"], 89.9)
        self.assertTrue(result["isPassed"])
        self.assertIn(result["tier"], ("good", "excellent"))

    def test_wrong_melody_scores_below_65_and_fails_with_retry_tier(self):
        ref_shape = np.interp(
            np.linspace(0.0, 1.0, 28),
            [0.0, 0.2, 0.45, 0.7, 1.0],
            [0.0, 2.2, 5.0, 2.0, 0.0],
        )
        wrong_shape = -ref_shape

        result = match_pitch_contours(make_points(wrong_shape), make_points(ref_shape))

        self.assertLess(result["accuracyScore"], 65.0)
        self.assertFalse(result["isPassed"])
        self.assertEqual(result["tier"], "retry")
        self.assertIn(result["primaryIssue"], ("pitch", "direction"))
        self.assertGreater(result["penalties"]["direction"], 0.0)

        # In-register S-curve inversion flags direction as the primary pedagogical issue.
        t = np.linspace(0.0, 1.0, 28)
        descending_wave = np.interp(t, [0.0, 0.35, 0.65, 1.0], [-1.5, 2.6, -2.6, 1.5])
        dir_result = match_pitch_contours(
            make_points(-descending_wave), make_points(descending_wave)
        )
        self.assertEqual(dir_result["primaryIssue"], "direction")

        # Verify primary issue classification across pitch, direction, range, and alignment.
        self.assertEqual(
            _select_primary_issue(80.0, 1.0, {"direction": 14.0, "range": 0.0, "warp": 12.0}, 4.0, 4.0)[0],
            "direction",
        )
        self.assertEqual(
            _select_primary_issue(55.0, 1.0, {"direction": 1.0, "range": 7.5, "warp": 0.0}, 0.3, 4.0)[0],
            "range",
        )
        self.assertEqual(
            _select_primary_issue(90.0, 0.85, {"direction": 2.0, "range": 0.5, "warp": 12.0}, 4.0, 4.0)[0],
            "alignment",
        )
        self.assertEqual(
            _select_primary_issue(45.0, 1.0, {"direction": 5.0, "range": 0.0, "warp": 2.0}, 4.0, 4.0)[0],
            "pitch",
        )

    def test_matcher_rejects_empty_and_aborted_recordings_below_min_voiced_floor(self):
        ref_points = make_points(
            np.interp(np.linspace(0.0, 1.0, 40), [0.0, 0.5, 1.0], [0.0, 3.0, 0.0])
        )
        for count in (0, 2, 6, 14):
            with self.subTest(voiced_frames=count):
                user_points = make_points(np.zeros(count), tonic_hz=220.0) if count else []
                result = match_pitch_contours(user_points, ref_points)
                self.assertEqual(result["accuracyScore"], 0.0)
                self.assertEqual(result["rawDtwScore"], 0.0)
                self.assertFalse(result["isPassed"])
                self.assertEqual(result["tier"], "retry")
                self.assertEqual(result["feedbackTier"], "retry")
                self.assertEqual(result["primaryIssue"], "too_short")
                self.assertIsNotNone(result["refinementHintHebrew"])
                self.assertEqual(
                    result["penalties"],
                    {"direction": 0.0, "range": 0.0, "warp": 0.0, "rawWarp": 0.0},
                )

    def test_rapid_talsha_like_contour_passes_without_relative_length_short_circuit(self):
        talsha_shape = np.interp(
            np.linspace(0.0, 1.0, 180),
            [0.0, 0.18, 0.36, 0.54, 0.75, 1.0],
            [-1.5, 1.5, 4.2, -0.5, 1.8, -2.0],
        )
        rapid_user_shape = np.interp(
            np.linspace(0.0, 1.0, 36),
            [0.0, 0.18, 0.36, 0.54, 0.75, 1.0],
            [-1.5, 1.5, 4.2, -0.5, 1.8, -2.0],
        )
        result = match_pitch_contours(
            make_points(rapid_user_shape, tonic_hz=240.0),
            make_points(talsha_shape, tonic_hz=145.0),
            user_tonic_f0=240.0,
            reference_tonic_f0=145.0,
        )

        self.assertGreaterEqual(result["accuracyScore"], 65.0)
        self.assertGreater(result["rawDtwScore"], 65.0)
        self.assertTrue(result["isPassed"])
        self.assertIn(result["tier"], ("good", "excellent"))

    def test_valid_pitch_shifted_fast_slow_and_capped_warp_contours_pass(self):
        canonical = np.interp(
            np.linspace(0.0, 1.0, 60),
            [0.0, 0.2, 0.42, 0.65, 0.85, 1.0],
            [-2.0, 1.0, 4.0, -1.0, 1.5, -2.0],
        )
        ref_points = make_points(canonical, tonic_hz=135.0)

        fast = np.interp(np.linspace(0.0, 1.0, 32), np.linspace(0.0, 1.0, 60), canonical)
        slow = np.interp(np.linspace(0.0, 1.0, 105), np.linspace(0.0, 1.0, 60), canonical)
        # Nonlinear timing distortion (held opening, compressed second half) triggers warp penalty.
        warped_axis = np.linspace(0.0, 1.0, 60) ** 2.6
        warped = np.interp(warped_axis, np.linspace(0.0, 1.0, 60), canonical)

        for label, curve, tonic in (
            ("pitch_shifted", canonical, 285.0),
            ("fast", fast, 195.0),
            ("slow", slow, 165.0),
            ("warped_tempo", warped, 150.0),
        ):
            with self.subTest(variant=label):
                res = match_pitch_contours(
                    make_points(curve, tonic_hz=tonic),
                    ref_points,
                    user_tonic_f0=tonic,
                    reference_tonic_f0=135.0,
                )
                self.assertGreaterEqual(res["accuracyScore"], 65.0)
                self.assertTrue(res["isPassed"])
                self.assertIn(res["tier"], ("good", "excellent"))
                self.assertLessEqual(
                    res["penalties"]["warp"],
                    DEFAULT_SCORING_CONFIG.max_warp_penalty,
                )

    def test_wrong_trope_wrong_note_and_missing_ending_contours_are_rejected(self):
        ref_shape = np.interp(
            np.linspace(0.0, 1.0, 64),
            [0.0, 0.22, 0.45, 0.68, 0.85, 1.0],
            [-2.0, 2.0, 4.5, -1.0, 3.0, -3.0],
        )
        ref_points = make_points(ref_shape, tonic_hz=150.0)

        wrong_trope = np.interp(
            np.linspace(0.0, 1.0, 64),
            [0.0, 0.3, 0.6, 1.0],
            [1.0, -3.5, 0.5, 3.5],
        )
        wrong_note = ref_shape.copy()
        wrong_note[18:42] = -5.5
        missing_ending = np.interp(
            np.linspace(0.0, 1.0, 22),
            np.linspace(0.0, 1.0, 30),
            ref_shape[:30],
        )

        for label, bad_shape in (
            ("wrong_trope", wrong_trope),
            ("wrong_note", wrong_note),
            ("missing_ending", missing_ending),
        ):
            with self.subTest(error_type=label):
                res = match_pitch_contours(make_points(bad_shape), ref_points)
                self.assertLess(res["accuracyScore"], 65.0)
                self.assertFalse(res["isPassed"])
                self.assertEqual(res["tier"], "retry")
                self.assertIn(res["primaryIssue"], ("pitch", "direction", "range", "alignment"))
                self.assertLess(res["accuracyScore"], res["rawDtwScore"])

    def test_good_tier_returns_refinement_hint_between_65_and_80(self):
        ref_shape = np.interp(
            np.linspace(0.0, 1.0, 50),
            [0.0, 0.25, 0.5, 0.75, 1.0],
            [0.0, 1.5, 4.0, 1.0, -1.5],
        )
        moderate_user = ref_shape * 0.45 + 0.9
        res = match_pitch_contours(make_points(moderate_user), make_points(ref_shape))

        self.assertGreaterEqual(res["accuracyScore"], 65.0)
        self.assertLess(res["accuracyScore"], 80.0)
        self.assertTrue(res["isPassed"])
        self.assertEqual(res["tier"], "good")
        self.assertIsNotNone(res["primaryIssue"])
        self.assertIsNotNone(res["refinementHintHebrew"])

    def test_coarse_to_fine_and_downsampling_cap_limit_fastdtw_work(self):
        long_ref = np.interp(
            np.linspace(0.0, 1.0, 193),
            [0.0, 0.2, 0.45, 0.7, 1.0],
            [-2.0, 2.0, 4.0, -1.0, 0.5],
        )
        long_user = np.interp(
            np.linspace(0.0, 1.0, 160),
            [0.0, 0.2, 0.45, 0.7, 1.0],
            [-2.0, 2.2, 4.1, -0.8, 0.5],
        )
        observed_lengths = []

        def spy_fastdtw(u_seq, r_seq, *, dist):
            observed_lengths.append((len(u_seq), len(r_seq)))
            return real_fastdtw(u_seq, r_seq, dist=dist)

        with patch("dsp.dtw_matcher.fastdtw", side_effect=spy_fastdtw) as mock_dtw:
            res = match_pitch_contours(make_points(long_user), make_points(long_ref))

        self.assertTrue(res["isPassed"])
        self.assertLessEqual(mock_dtw.call_count, 4)
        self.assertTrue(all(u_len <= 90 and r_len <= 90 for u_len, r_len in observed_lengths))

    def test_multi_variant_reference_evaluation_picks_best_variant(self):
        base = np.interp(
            np.linspace(0.0, 1.0, 45),
            [0.0, 0.25, 0.55, 0.8, 1.0],
            [0.0, 2.5, 4.0, 1.0, -1.5],
        )
        variant_other = {"id": "var-1", "tonicF0Hz": 150.0, "points": make_points(-base, tonic_hz=150.0)}
        variant_match = {"id": "var-moroccan-2", "tonicF0Hz": 150.0, "points": make_points(base, tonic_hz=150.0)}

        res = match_pitch_against_variants(
            make_points(base, tonic_hz=230.0),
            [variant_other, variant_match],
            user_tonic_f0=230.0,
        )

        self.assertEqual(res["matchedVariantIndex"], 1)
        self.assertEqual(res["matchedVariantId"], "var-moroccan-2")
        self.assertGreaterEqual(res["accuracyScore"], 95.0)
        self.assertTrue(res["isPassed"])

    def test_fastapi_score_attempt_contract_backward_compatibility_and_variants(self):
        health_status, health_json = asyncio.run(_asgi_request("GET", "/health"))
        self.assertEqual(health_status, 200)
        self.assertEqual(health_json["status"], "healthy")

        melody = np.interp(
            np.linspace(0.0, 1.0, 36),
            [0.0, 0.25, 0.55, 0.8, 1.0],
            [-1.0, 2.0, 4.0, 0.5, -1.5],
        )
        user_contour = {"tonicF0Hz": 240.0, "points": make_points(melody, tonic_hz=240.0)}
        ref_points = make_points(melody, tonic_hz=140.0)

        legacy_required = {
            "dtwDistance",
            "accuracyScore",
            "pitchAccuracy",
            "timingAccuracy",
            "isPassed",
            "feedbackHebrew",
        }
        new_fields = {
            "rawDtwScore",
            "tier",
            "feedbackTier",
            "primaryIssue",
            "refinementHintHebrew",
            "penalties",
            "matchedVariantIndex",
            "matchedVariantId",
        }

        status_dict, payload = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {
                    "userContour": user_contour,
                    "referenceContour": {"tonicF0Hz": 140.0, "points": ref_points},
                    "referenceTonicF0": 140.0,
                },
            )
        )
        self.assertEqual(status_dict, 200)
        self.assertTrue(legacy_required.issubset(payload.keys()))
        self.assertTrue(new_fields.issubset(payload.keys()))
        self.assertEqual(payload["accuracyScore"], 100.0)
        self.assertEqual(payload["feedbackTier"], "excellent")
        self.assertIn("rawWarp", payload["penalties"])
        self.assertTrue(payload["isPassed"])
        DTWResult(**payload)

        status_list, payload_list = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {
                    "userContour": user_contour,
                    "referenceContour": ref_points,
                    "referenceTonicF0": 140.0,
                },
            )
        )
        self.assertEqual(status_list, 200)
        self.assertEqual(payload_list["accuracyScore"], 100.0)

        status_multi, payload_multi = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {
                    "userContour": user_contour,
                    "referenceContours": [
                        {"id": "alt-1", "tonicF0Hz": 140.0, "points": make_points(-melody, tonic_hz=140.0)},
                        {"id": "alt-2", "tonicF0Hz": 140.0, "points": ref_points},
                    ],
                },
            )
        )
        self.assertEqual(status_multi, 200)
        self.assertEqual(payload_multi["matchedVariantIndex"], 1)
        self.assertEqual(payload_multi["matchedVariantId"], "alt-2")

        status_wrapped, payload_wrapped = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {
                    "userContour": user_contour,
                    "referenceContour": {
                        "variants": [
                            {"id": "w-0", "tonicF0Hz": 140.0, "points": make_points(-melody, tonic_hz=140.0)},
                            {"id": "w-1", "tonicF0Hz": 140.0, "points": ref_points},
                        ]
                    },
                },
            )
        )
        self.assertEqual(status_wrapped, 200)
        self.assertEqual(payload_wrapped["matchedVariantIndex"], 1)
        self.assertEqual(payload_wrapped["matchedVariantId"], "w-1")

        bad_status, _ = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {"userContour": {"points": []}, "referenceContour": []},
            )
        )
        self.assertEqual(bad_status, 400)

    def test_production_matching_p95_latency_under_300ms(self):
        ref = make_points(
            np.interp(np.linspace(0.0, 1.0, 193), [0.0, 0.3, 0.65, 1.0], [-2.0, 4.0, -1.0, 0.5]),
            tonic_hz=150.0,
        )
        user = make_points(
            np.interp(np.linspace(0.0, 1.0, 180), [0.0, 0.3, 0.65, 1.0], [-1.8, 4.2, -0.8, 0.6]),
            tonic_hz=235.0,
        )
        match_pitch_contours(user, ref, user_tonic_f0=235.0, reference_tonic_f0=150.0)

        latencies_ms = []
        for _ in range(30):
            start = perf_counter()
            match_pitch_contours(user, ref, user_tonic_f0=235.0, reference_tonic_f0=150.0)
            latencies_ms.append((perf_counter() - start) * 1000.0)

        p95_ms = float(np.percentile(latencies_ms, 95))
        self.assertLess(p95_ms, 300.0)

    @unittest.skipUnless(
        FROZEN_PATH.is_file() and IND_SEG_PATH.is_file(),
        "private holdout fixtures not available",
    )
    def test_rapid_independent_05_017_talsha_passes_production_matcher(self):
        frozen = read_json(FROZEN_PATH)
        talsha_single = frozen["references"]["single"]["seed-taam-talsha"]
        talsha_dba = frozen["references"]["dba"]["seed-taam-talsha"]
        ind_seg = read_json(IND_SEG_PATH)
        seg = next(
            s
            for src in ind_seg["sources"]
            for s in src["segments"]
            if s["segmentId"] == "independent-05-017"
        )
        single_res = match_pitch_contours(
            seg["contour"]["points"],
            talsha_single["points"],
            user_tonic_f0=seg["contour"]["tonicF0Hz"],
            reference_tonic_f0=talsha_single["tonic"],
        )
        # No 30% relative-length short-circuit (previously forced 0.0).
        self.assertGreater(single_res["rawDtwScore"], 70.0)

        best_res = match_pitch_against_variants(
            seg["contour"]["points"],
            [
                {"id": "single", "tonicF0Hz": talsha_single["tonic"], "points": talsha_single["points"]},
                {"id": "dba", "tonicF0Hz": talsha_dba["tonic"], "points": talsha_dba["points"]},
            ],
            user_tonic_f0=seg["contour"]["tonicF0Hz"],
        )
        self.assertGreaterEqual(best_res["accuracyScore"], 65.0)
        self.assertTrue(best_res["isPassed"])

    def test_matcher_penalizes_flat_monotone_hum_against_melodic_reference(self):
        ref_points = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": 3.0 if 7 <= idx <= 17 else 0.0, "isVoiced": True}
            for idx in range(25)
        ]
        flat_hum = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": 0.0, "isVoiced": True}
            for idx in range(25)
        ]

        result = match_pitch_contours(flat_hum, ref_points)

        self.assertFalse(result["isPassed"])
        self.assertLessEqual(result["pitchAccuracy"], 55.0)
        self.assertEqual(result["primaryIssue"], "range")

    def test_matcher_rejects_choppy_spoken_nonsense_with_low_continuity_or_correlation(self):
        ref_points = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": -2.0 + (idx / 35.0) * 5.0, "isVoiced": True}
            for idx in range(36)
        ]
        choppy_speech = [
            {
                "timestampMs": idx * 50,
                "f0Hz": 150.0 if idx % 2 == 0 else 0.0,
                "semitoneRel": (2.0 - (idx / 35.0) * 4.0) if idx % 2 == 0 else 0.0,
                "isVoiced": idx % 2 == 0,
            }
            for idx in range(36)
        ]

        result = match_pitch_contours(choppy_speech, ref_points)

        self.assertFalse(result["isPassed"])
        self.assertLess(result["accuracyScore"], 65.0)
        self.assertEqual(result["tier"], "retry")

    def test_matcher_normalizes_each_voice_with_its_own_tonic(self):
        shape = np.interp(np.linspace(0.0, 1.0, 24), [0.0, 0.3, 0.65, 1.0], [0.0, 1.5, 5.0, 2.0])

        def contour(tonic):
            return [
                {
                    "f0Hz": float(tonic * (2.0 ** (float(semitone) / 12.0))),
                    "semitoneRel": 99.0,
                    "isVoiced": True,
                }
                for semitone in shape
            ]

        result = match_pitch_contours(
            contour(220.0),
            contour(110.0),
            user_tonic_f0=220.0,
            reference_tonic_f0=110.0,
        )

        self.assertEqual(result["accuracyScore"], 100.0)
        self.assertEqual(result["rawDtwScore"], 100.0)
        self.assertTrue(result["isPassed"])
        self.assertEqual(result["tier"], "excellent")

    @patch("dsp.pitch_extractor.librosa.times_like")
    @patch("dsp.pitch_extractor.librosa.pyin")
    @patch("dsp.pitch_extractor.librosa.load")
    def test_extractor_strips_silent_edges_and_rebases_timestamps(
        self,
        mock_load,
        mock_pyin,
        mock_times_like,
    ):
        mock_load.return_value = (np.zeros(4096), 22050)
        mock_pyin.return_value = (
            np.array([0.0, 0.0, 100.0, 110.0, 120.0, 0.0]),
            np.array([False, False, True, True, True, False]),
            np.array([0.0, 0.0, 0.95, 0.98, 0.96, 0.0]),
        )
        mock_times_like.return_value = np.array([0.0, 0.1, 0.2, 0.3, 0.4, 0.5])

        result = extract_pitch_contour("ignored.wav")

        self.assertEqual(len(result["points"]), 3)
        self.assertEqual([point["timestampMs"] for point in result["points"]], [0, 100, 200])
        self.assertTrue(all(point["isVoiced"] for point in result["points"]))
        self.assertEqual(result["durationMs"], 223)

    def test_compute_median_tonic_filters_invalid_frequencies_and_falls_back(self):
        f0 = np.array([30.0, 45.0, 200.0, 220.0, 950.0, 1200.0])
        voiced = np.array([True, True, True, True, True, True])
        self.assertEqual(compute_median_tonic(f0, voiced), 210.0)

        all_invalid_f0 = np.array([20.0, 900.0])
        all_invalid_voiced = np.array([True, True])
        self.assertEqual(compute_median_tonic(all_invalid_f0, all_invalid_voiced), 220.0)

    @patch("dsp.pitch_extractor.librosa.load")
    def test_extractor_raises_on_empty_audio(self, mock_load):
        mock_load.return_value = (np.array([]), 22050)
        with self.assertRaises(ValueError):
            extract_pitch_contour("empty.wav")

    @patch("dsp.pitch_extractor.librosa.times_like")
    @patch("dsp.pitch_extractor.librosa.pyin")
    @patch("dsp.pitch_extractor.librosa.load")
    def test_extractor_filters_low_confidence_noise_and_handles_silence(
        self,
        mock_load,
        mock_pyin,
        mock_times_like,
    ):
        mock_load.return_value = (np.zeros(4096), 22050)
        mock_pyin.return_value = (
            np.array([75.0, 80.0, 0.0]),
            np.array([True, True, False]),
            np.array([0.05, 0.02, 0.0]),  # Below default min_voiced_probability=0.1
        )
        mock_times_like.return_value = np.array([0.0, 0.1, 0.2])

        result = extract_pitch_contour("noise_only.wav")

        self.assertEqual(result["tonicF0Hz"], 220.0)
        self.assertFalse(any(point["isVoiced"] for point in result["points"]))

    def test_free_word_mode_tolerates_leading_syllables_and_short_trope_guidance(self):
        from dataclasses import replace as dc_replace
        from dsp.reference_registry import ReferenceRegistry

        base = np.interp(
            np.linspace(0.0, 1.0, 48),
            [0.0, 0.25, 0.55, 0.8, 1.0],
            [0.0, 2.2, 4.0, 1.2, -1.5],
        )
        warped_axis = np.linspace(0.0, 1.0, 56) ** 2.4
        custom_word_curve = np.interp(warped_axis, np.linspace(0.0, 1.0, 48), base)

        legacy_like = dc_replace(DEFAULT_SCORING_CONFIG, min_relative_voiced_ratio=0.9)
        free_res = match_pitch_contours(
            make_points(custom_word_curve, tonic_hz=235.0),
            make_points(base, tonic_hz=145.0),
            user_tonic_f0=235.0,
            reference_tonic_f0=145.0,
            config=legacy_like,
            challenge_mode="free_word",
            trope_id="seed-taam-zaqef-qaton",
        )
        self.assertTrue(free_res["isPassed"])
        self.assertEqual(free_res["challengeMode"], "free_word")
        self.assertLessEqual(free_res["penalties"]["warp"], 12.0)

        short_align = match_pitch_contours(
            make_points(np.full(22, 0.5)),
            make_points(base),
            challenge_mode="free_word",
            trope_id="seed-taam-zaqef-qaton",
        )
        self.assertFalse(short_align["isPassed"])
        self.assertEqual(short_align["challengeMode"], "free_word")
        self.assertIsNotNone(short_align["refinementHintHebrew"])

        moderate_warped = np.interp(
            np.linspace(0.0, 1.0, 48) ** 2.8,
            np.linspace(0.0, 1.0, 48),
            base * 0.65 + 0.5,
        )
        moderate_res = match_pitch_contours(
            make_points(moderate_warped),
            make_points(base),
            challenge_mode="free_word",
            trope_id="seed-taam-zaqef-qaton",
        )
        if moderate_res["primaryIssue"] == "alignment" and moderate_res["refinementHintHebrew"]:
            self.assertIn("2–4 הברות", moderate_res["refinementHintHebrew"])

        reg = ReferenceRegistry()
        reg.upsert_trope("seed-taam-zaqef-qaton", "זקף קטון", "Zaqef Qaton")
        reg.register_variant(
            "seed-taam-zaqef-qaton",
            "var-zakef-neutral",
            "תבנית ניטרלית",
            "Neutral Template",
            145.0,
            make_points(base, tonic_hz=145.0),
            kind="single",
        )
        prev_registry = getattr(app.state, "reference_registry", None)
        app.state.reference_registry = reg
        try:
            status_fw, payload_fw = asyncio.run(
                _asgi_request(
                    "POST",
                    "/api/v1/score-attempt",
                    {
                        "userContour": {
                            "tonicF0Hz": 235.0,
                            "points": make_points(base, tonic_hz=235.0),
                        },
                        "tropeId": "seed-taam-zaqef-qaton",
                        "wordHebrew": "אליאב",
                        "challengeMode": "free_word",
                    },
                )
            )
            self.assertEqual(status_fw, 200)
            self.assertTrue(payload_fw["isPassed"])
            self.assertEqual(payload_fw["challengeMode"], "free_word")
            self.assertEqual(payload_fw["matchedVariantId"], "var-zakef-neutral")
            DTWResult(**payload_fw)
        finally:
            app.state.reference_registry = prev_registry

    def test_reference_aware_min_voiced_frames_for_atnah_short_and_normal_refs(self):
        self.assertTrue(is_short_trope("atnah"))
        self.assertTrue(is_short_trope("אתנח"))
        self.assertEqual(compute_effective_min_voiced_frames(15, 8), 6)
        self.assertEqual(compute_effective_min_voiced_frames(15, 11), 6)
        self.assertEqual(compute_effective_min_voiced_frames(15, 30), 15)
        self.assertEqual(compute_effective_min_voiced_frames(15, 60), 15)

        # 8-frame Atnach-like reference: self-score 100, accepts 6 frames, rejects 5 frames
        atnah_shape = np.array([-1.5, -0.5, 0.5, 1.5, 1.0, 0.2, -0.5, -1.2])
        atnah_ref = make_points(atnah_shape, tonic_hz=150.0)
        atnah_self = match_pitch_contours(atnah_ref, atnah_ref, 150.0, 150.0, trope_id="atnah")
        self.assertEqual(atnah_self["accuracyScore"], 100.0)
        self.assertTrue(atnah_self["isPassed"])
        self.assertIsNone(atnah_self["primaryIssue"])

        six_frame_user = make_points(np.interp(np.linspace(0, 1, 6), np.linspace(0, 1, 8), atnah_shape), tonic_hz=155.0)
        six_res = match_pitch_contours(six_frame_user, atnah_ref, 155.0, 150.0, trope_id="אתנח")
        self.assertNotEqual(six_res["primaryIssue"], "too_short")
        self.assertGreater(six_res["accuracyScore"], 0.0)

        five_frame_user = make_points(np.interp(np.linspace(0, 1, 5), np.linspace(0, 1, 8), atnah_shape), tonic_hz=155.0)
        five_res = match_pitch_contours(five_frame_user, atnah_ref, 155.0, 150.0, trope_id="אתנח")
        self.assertEqual(five_res["primaryIssue"], "too_short")
        self.assertEqual(five_res["accuracyScore"], 0.0)

        # 11-frame short reference (maarich-8/9/10 length) passes self-evaluation
        short_11 = np.interp(np.linspace(0, 1, 11), np.linspace(0, 1, 8), atnah_shape)
        ref_11 = make_points(short_11, tonic_hz=172.0)
        self_11 = match_pitch_contours(ref_11, ref_11, 172.0, 172.0, trope_id="maarich")
        self.assertEqual(self_11["accuracyScore"], 100.0)
        self.assertTrue(self_11["isPassed"])

        # Normal/long reference (>= 30 frames) strictly keeps the 15-frame floor
        long_shape = np.interp(np.linspace(0, 1, 36), [0.0, 0.25, 0.6, 1.0], [-1.5, 2.0, 3.5, -1.5])
        long_ref = make_points(long_shape, tonic_hz=150.0)
        user_14 = make_points(np.interp(np.linspace(0, 1, 14), np.linspace(0, 1, 36), long_shape), tonic_hz=150.0)
        user_15 = make_points(np.interp(np.linspace(0, 1, 15), np.linspace(0, 1, 36), long_shape), tonic_hz=150.0)

        res_14 = match_pitch_contours(user_14, long_ref, 150.0, 150.0)
        self.assertEqual(res_14["primaryIssue"], "too_short")
        self.assertEqual(res_14["accuracyScore"], 0.0)

        res_15 = match_pitch_contours(user_15, long_ref, 150.0, 150.0)
        self.assertNotEqual(res_15["primaryIssue"], "too_short")
        self.assertGreater(res_15["accuracyScore"], 0.0)

        # free_word respects the same reference-aware cap for short refs and keeps 15 for >= 30 frames
        fw_atnah_6 = match_pitch_contours(six_frame_user, atnah_ref, 155.0, 150.0, challenge_mode="free_word", trope_id="atnah")
        self.assertNotEqual(fw_atnah_6["primaryIssue"], "too_short")
        self.assertGreater(fw_atnah_6["accuracyScore"], 0.0)

        fw_atnah_5 = match_pitch_contours(five_frame_user, atnah_ref, 155.0, 150.0, challenge_mode="free_word", trope_id="atnah")
        self.assertEqual(fw_atnah_5["primaryIssue"], "too_short")

        fw_long_14 = match_pitch_contours(user_14, long_ref, 150.0, 150.0, challenge_mode="free_word", trope_id="tarha")
        self.assertEqual(fw_long_14["primaryIssue"], "too_short")

        fw_long_15 = match_pitch_contours(user_15, long_ref, 150.0, 150.0, challenge_mode="free_word", trope_id="tarha")
        self.assertNotEqual(fw_long_15["primaryIssue"], "too_short")
        self.assertGreater(fw_long_15["accuracyScore"], 0.0)


if __name__ == "__main__":
    unittest.main()
