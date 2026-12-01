import unittest
from unittest.mock import patch

import numpy as np

from dsp.dtw_matcher import (
    match_pitch_contours,
    pitch_accuracy_from_distance,
    timing_accuracy_from_ratio,
)
from dsp.normalizer import compute_median_tonic
from dsp.pitch_extractor import extract_pitch_contour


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
        base_shape = [0.0, 0.5, 1.5, 2.5, 2.0, 1.0, 0.5, 0.0, -1.0, 0.0]
        ref_points = [
            {
                "timestampMs": idx * 100,
                "f0Hz": 150.0 * (2 ** (st / 12)),
                "semitoneRel": st,
                "isVoiced": True,
            }
            for idx, st in enumerate(base_shape)
        ]

        # Simulate phone recording: leading/trailing silence, ~0.35st drift, vibrato, ~25% slower
        vibrato = [0.15, -0.15, 0.2, -0.1, 0.15, -0.2, 0.1, -0.15, 0.1, 0.0]
        user_active = [
            {
                "timestampMs": idx * 125 + 300,
                "f0Hz": 150.0 * (2 ** ((st + 0.35 + vibrato[idx]) / 12)),
                "semitoneRel": st + 0.35 + vibrato[idx],
                "isVoiced": True,
            }
            for idx, st in enumerate(base_shape)
        ]
        silent_prefix = [
            {"timestampMs": 0, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
            {"timestampMs": 150, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
        ]
        silent_suffix = [
            {"timestampMs": 1700, "f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
        ]

        result = match_pitch_contours(
            silent_prefix + user_active + silent_suffix,
            ref_points,
        )

        self.assertGreater(result["accuracyScore"], 90.0)
        self.assertTrue(result["isPassed"])

    def test_good_learner_rendition_scores_between_75_and_89(self):
        ref_shape = [0.0, 0.0, 4.0, 4.0, 4.0, 0.0, 0.0]
        learner_shape = [0.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0]
        ref_points = [
            {"timestampMs": idx * 100, "f0Hz": 150.0, "semitoneRel": st, "isVoiced": True}
            for idx, st in enumerate(ref_shape)
        ]
        learner_points = [
            {
                "timestampMs": idx * 110,
                "f0Hz": 150.0,
                "semitoneRel": st,
                "isVoiced": True,
            }
            for idx, st in enumerate(learner_shape)
        ]

        result = match_pitch_contours(learner_points, ref_points)

        self.assertGreaterEqual(result["accuracyScore"], 75.0)
        self.assertLessEqual(result["accuracyScore"], 89.9)
        self.assertTrue(result["isPassed"])

    def test_wrong_melody_scores_below_65_and_fails(self):
        ref_shape = [0.0, 2.0, 4.0, 5.0, 4.0, 2.0, 0.0]
        wrong_shape = [0.0, -3.0, -5.0, -6.0, -4.0, -2.0, 0.0]

        ref_points = [
            {"timestampMs": idx * 100, "f0Hz": 150.0, "semitoneRel": st, "isVoiced": True}
            for idx, st in enumerate(ref_shape)
        ]
        wrong_points = [
            {"timestampMs": idx * 100, "f0Hz": 150.0, "semitoneRel": st, "isVoiced": True}
            for idx, st in enumerate(wrong_shape)
        ]

        result = match_pitch_contours(wrong_points, ref_points)

        self.assertLess(result["accuracyScore"], 65.0)
        self.assertFalse(result["isPassed"])

    def test_matcher_rejects_short_noise_blip_against_full_cantillation(self):
        ref_points = [
            {"timestampMs": idx * 25, "f0Hz": 150.0, "semitoneRel": (idx % 5) * 0.6, "isVoiced": True}
            for idx in range(40)
        ]
        short_blip = [
            {"timestampMs": idx * 25, "f0Hz": 500.0, "semitoneRel": 0.0, "isVoiced": True}
            for idx in range(6)
        ]

        result = match_pitch_contours(short_blip, ref_points)

        self.assertFalse(result["isPassed"])
        self.assertEqual(result["accuracyScore"], 0.0)

    def test_matcher_penalizes_flat_monotone_hum_against_melodic_reference(self):
        ref_points = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": 3.0 if 6 <= idx <= 13 else 0.0, "isVoiced": True}
            for idx in range(20)
        ]
        flat_hum = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": 0.0, "isVoiced": True}
            for idx in range(20)
        ]

        result = match_pitch_contours(flat_hum, ref_points)

        self.assertFalse(result["isPassed"])
        self.assertLessEqual(result["pitchAccuracy"], 55.0)

    def test_matcher_rejects_choppy_spoken_nonsense_with_low_continuity_or_correlation(self):
        ref_points = [
            {"timestampMs": idx * 50, "f0Hz": 150.0, "semitoneRel": -2.0 + (idx / 19.0) * 5.0, "isVoiced": True}
            for idx in range(20)
        ]
        # Spoken nonsense: alternating voiced speech syllables and unvoiced consonant gaps + opposite shape
        choppy_speech = [
            {
                "timestampMs": idx * 50,
                "f0Hz": 150.0 if idx % 2 == 0 else 0.0,
                "semitoneRel": (2.0 - (idx / 19.0) * 4.0) if idx % 2 == 0 else 0.0,
                "isVoiced": idx % 2 == 0,
            }
            for idx in range(20)
        ]

        result = match_pitch_contours(choppy_speech, ref_points)

        self.assertFalse(result["isPassed"])
        self.assertLess(result["accuracyScore"], 65.0)

    def test_matcher_normalizes_each_voice_with_its_own_tonic(self):
        shape = [0, 1, 3, 5, 2]

        def contour(tonic):
            return [
                {
                    "f0Hz": tonic * (2 ** (semitone / 12)),
                    "semitoneRel": 99,
                    "isVoiced": True,
                }
                for semitone in shape
            ]

        result = match_pitch_contours(
            contour(220),
            contour(110),
            user_tonic_f0=220,
            reference_tonic_f0=110,
        )

        self.assertEqual(result["accuracyScore"], 100.0)
        self.assertTrue(result["isPassed"])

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

    def test_matcher_rejects_insufficient_voiced_frames(self):
        short_user = [
            {"f0Hz": 220.0, "semitoneRel": 0.0, "isVoiced": True},
            {"f0Hz": 220.0, "semitoneRel": 0.0, "isVoiced": True},
            {"f0Hz": 0.0, "semitoneRel": 0.0, "isVoiced": False},
        ]
        ref = [{"f0Hz": 220.0, "semitoneRel": 0.0, "isVoiced": True} for _ in range(6)]

        result = match_pitch_contours(short_user, ref)

        self.assertEqual(result["dtwDistance"], 999.0)
        self.assertEqual(result["accuracyScore"], 0.0)
        self.assertFalse(result["isPassed"])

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


if __name__ == "__main__":
    unittest.main()
