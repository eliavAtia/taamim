from copy import deepcopy

import numpy as np
import pytest

from dsp.dtw_matcher import match_pitch_contours
from experiments.dba.benchmark import Reference
from experiments.phase2.collect import make_folds
from experiments.phase2.features import (
    FEATURES, Alignment, alignment_features, experimental_score, observe_match,
    path_geometry, reference_coverage, reference_features, shape_descriptors,
)
from experiments.phase2.fit import classify, validate_cv
from experiments.phase2.metrics import THRESHOLDS, choose_threshold, metrics, sweep
from experiments.phase2.truncation import CUTS, retain_audio


MELODY = np.interp(np.linspace(0, 1, 50), [0, .24, .46, .62, .85, 1], [-2, .5, 4, -.5, 1, -2])


def contour(values, tonic=220.0):
    return {"tonicF0Hz": tonic, "points": [
        {"timestampMs": index * 23, "semitoneRel": float(pitch), "isVoiced": True,
         "f0Hz": tonic * 2 ** (float(pitch) / 12)} for index, pitch in enumerate(values)]}


def ref(values, tonic=220.0):
    return Reference("ref", contour(values, tonic)["points"], tonic)


def diagonal(user, reference):
    frames = np.arange(len(user))
    return Alignment(np.asarray(user), np.asarray(reference), np.column_stack((frames, frames)), 0, 0)


def test_observation_reuses_original_comparison_and_is_transposition_invariant():
    reference = ref(MELODY, 150)
    user = contour(MELODY, 285)
    expected = match_pitch_contours(user["points"], reference.points, 285, 150)
    result = observe_match(user, reference)
    assert result.score == expected
    assert result.calls == 5
    assert result.alignment.shift == 0
    assert result.score["accuracyScore"] == 100
    penalties = alignment_features(result.alignment, reference_features(reference))
    assert all(value == pytest.approx(0, abs=1e-6) for value in penalties.values())
    assert observe_match(user, reference, no_drift=True).calls == 1


def test_feature_penalties_tolerate_uniform_tempo_changes_without_extra_dtw():
    reference = ref(MELODY)
    stretched = contour(np.repeat(MELODY, 2))
    result = observe_match(stretched, reference)
    penalties = alignment_features(result.alignment, reference_features(reference))
    assert result.calls == 5
    assert penalties["warp"] < 0.1
    assert penalties["coverage"] < 0.1
    assert experimental_score(result.score["accuracyScore"], penalties, {"direction": 24, "warp": 24}) >= 75


def test_direction_and_derivative_detect_an_inverted_phrase():
    normal = np.linspace(-3, 4, 40)
    shape = shape_descriptors(normal, FEATURES)
    correct = alignment_features(diagonal(normal, normal), shape)
    inverted = alignment_features(diagonal(normal[::-1], normal), shape)
    assert inverted["direction"] > correct["direction"] + .5
    assert inverted["derivative"] > correct["derivative"] + .2
    assert inverted["endpoints"] > .5
    assert inverted["range"] == pytest.approx(0)


def test_range_and_turning_penalize_lost_melodic_shape():
    shape = shape_descriptors(MELODY, FEATURES)
    narrow = alignment_features(diagonal(MELODY / 5, MELODY), shape)
    flat = alignment_features(diagonal(np.zeros(len(MELODY)), MELODY), shape)
    assert narrow["range"] > .8
    assert flat["turning"] == 1
    observation = observe_match(contour(np.zeros(len(MELODY))), ref(MELODY))
    assert not observation.score["isPassed"]


def test_wrong_melody_scores_lower_with_shape_penalty():
    reference = ref(MELODY)
    wrong = observe_match(contour(MELODY[::-1]), reference)
    features = alignment_features(wrong.alignment, reference_features(reference))
    adjusted = experimental_score(wrong.score["accuracyScore"], features, {"direction": 24, "warp": 24})
    assert adjusted <= wrong.score["accuracyScore"] - 5
    inverted = observe_match(contour(-MELODY), reference)
    penalties = alignment_features(inverted.alignment, reference_features(reference))
    assert experimental_score(inverted.score["accuracyScore"], penalties, {"direction": 24, "warp": 24}) < 70


def test_path_warp_and_melodic_coverage_detect_frame_reuse():
    n = len(MELODY)
    path = np.asarray([(0, j) for j in range(n)] + [(i, n - 1) for i in range(1, n)])
    cost = float(np.mean(np.abs(MELODY[path[:, 0]] - MELODY[path[:, 1]])))
    warped = Alignment(MELODY, MELODY, path, 0, cost)
    good = diagonal(MELODY, MELODY)
    assert path_geometry(path, n, n)[0] > .8
    assert path_geometry(good.path, n, n) == (0, 0)
    assert reference_coverage(warped)[0] < .25
    assert reference_coverage(good) == (1, 1)
    features = alignment_features(warped, reference_features(ref(MELODY)), ("warp", "coverage"))
    assert all(value > .75 for value in features.values())


def test_reference_coverage_detects_missing_contour_section():
    reference = ref(MELODY)
    incomplete = observe_match(contour(MELODY[:25]), reference)
    penalties = alignment_features(incomplete.alignment, reference_features(reference))
    assert penalties["coverage"] > .15
    assert experimental_score(incomplete.score["accuracyScore"], penalties, {"coverage": 24}) < incomplete.score["accuracyScore"]


def test_all_six_controlled_cuts_operate_on_waveform_time():
    values = np.arange(1000, dtype=float)
    cut = {key: retain_audio(values, 1000, ranges) for key, ranges in CUTS.items()}
    assert len(cut) == 6
    assert [len(cut[key]) for key in ("prefix25", "prefix50", "prefix75")] == [250, 500, 750]
    assert cut["missing_start25"][0] == 250
    assert cut["missing_end15"][-1] == 849
    assert len(cut["missing_middle25"]) == 735
    assert cut["missing_middle25"][0] == 0 and cut["missing_middle25"][-1] == 999
    assert not np.allclose(cut["missing_middle25"], values[:735])


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), "not-a-pitch"])
def test_invalid_contours_are_rejected_before_experimental_scoring(bad):
    user = contour(MELODY)
    user["points"][0]["semitoneRel"] = bad
    with pytest.raises(ValueError, match="pitch"):
        observe_match(user, ref(MELODY))


def test_legacy_and_short_reference_contours_remain_accepted_inputs():
    points = [{"semitoneRel": 0.0}]
    legacy = Reference("legacy", points, None)
    summary = reference_features(legacy)
    observation = observe_match(contour(np.zeros(7)), legacy)
    features = alignment_features(observation.alignment, summary)
    assert all(np.isfinite(value) for value in features.values())
    assert observe_match({"points": []}, legacy).score["accuracyScore"] == 0
    with pytest.raises(ValueError, match="Empty voiced"):
        reference_features(Reference("empty", [], None))


def test_threshold_sweep_and_ranking_are_independent_of_decision_threshold():
    rows = [{"segmentId": segment, "actualTropeId": actual, "targetTropeId": target}
            for segment, actual in (("one", "a"), ("two", "b")) for target in ("a", "b")]
    scores = [92, 87, 83, 90]
    assert len(THRESHOLDS) == len(sweep(rows, scores)) == 30
    assert choose_threshold(rows, scores)["threshold"] == 90
    assert classify(rows, scores, ["a", "b"])["accuracy"] == 1
    summary = metrics([True, True, False, False], [True, False, True, False])
    assert {summary[k] for k in ("trueAcceptance", "falseAcceptance", "falseRejection", "precision", "f1", "balancedAccuracy")} == {.5}


def test_folds_cover_each_training_take_once_and_never_include_a_test_row_in_tuning():
    training = [{"segmentId": f"a{i}", "tropeId": "a"} for i in range(7)]
    folds = make_folds(training, ["a"])
    assert {v["segmentId"] for fold in folds for v in fold} == {v["segmentId"] for v in training}
    assert sum(len(fold) for fold in folds) == len(training)
    payload = {"stage": "cv", "folds": [{"fold": 0, "validationIds": ["a0"],
                                          "referenceTrainingIds": ["a1"], "referenceIds": {"a": "a1"}}],
               "rows": [{"stage": "cv", "fold": 0, "targetTropeId": "a", "method": "single",
                         "segmentId": "a0", "referenceId": "a1"}]}
    validate_cv(payload)
    overlap = deepcopy(payload)
    overlap["folds"][0]["referenceTrainingIds"].append("a0")
    with pytest.raises(ValueError, match="overlap"):
        validate_cv(overlap)
    payload["rows"][0]["stage"] = "exploratory"
    with pytest.raises(ValueError, match="training-only"):
        validate_cv(payload)
