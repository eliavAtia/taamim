import json
from pathlib import Path
import subprocess
from unittest.mock import patch

from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np
import pytest
import soundfile as sf

from dsp import dtw_matcher
from experiments.dba.benchmark import Reference
from experiments.dba.common import read_json, sha256, write_json
from experiments.phase3.freeze import load_frozen, scoring_fingerprints
from experiments.phase3.hybrid import (
    CHANNELS, collect_features, compare, hybrid_score, prepare_reference, spec,
)
from experiments.phase3.independent import score_one, summarize_independent
from experiments.phase3.ornament import prominent_turn
from experiments.phase3.ingest import (
    MANIFEST, initialize, inventory, label_segments, prepare, reviewed_bounds, segment_source,
    validate_manifest, validated_performances,
)
from experiments.phase2.features import observe_match


MELODY = np.interp(np.linspace(0, 1, 60), [0, .2, .39, .57, .72, .85, 1], [-2, 2, 4, -1, 2, 0, -2])


def contour(values, tonic=220):
    return {"tonicF0Hz": tonic, "points": [
        {"timestampMs": index * 23, "semitoneRel": float(value), "isVoiced": True,
         "f0Hz": tonic * 2 ** (value / 12)} for index, value in enumerate(values)]}


def channels(**values):
    return dict(dict.fromkeys(CHANNELS, 0.0), relativeLength=1.0) | values


def test_tolerance_power_and_penalty_cap_are_separable():
    values = channels(direction=.5, warp=.6)
    assert hybrid_score(95, values, spec({"direction": 20}, tolerance={"direction": .5})) == 95
    assert hybrid_score(95, values, spec({"direction": 20}, power=2)) == 90
    capped = hybrid_score(95, values, spec({"direction": 20, "warp": 20}, cap=8), explain=True)
    assert capped["score"] == 87
    assert sum(capped["penalties"].values()) == pytest.approx(8)
    assert capped["capReduction"] == pytest.approx(14)


def test_adaptive_and_conditional_penalties_use_melodic_evidence():
    adaptive = spec({"warp": 24}, adaptive=True)
    aligned = channels(warp=.5, relativeLength=.45, transition=.05)
    distorted = channels(warp=.5, relativeLength=.45, transition=.95)
    assert hybrid_score(90, aligned, adaptive) > hybrid_score(90, distorted, adaptive)
    conditional = spec({"direction": 20}, conditional=True)
    assert hybrid_score(90, channels(direction=.75), conditional) > hybrid_score(
        90, channels(direction=.75, warp=.8, transition=.8), conditional)


def test_deduplication_cannot_charge_two_shape_failures_twice():
    values = channels(direction=.5, derivative=.5, warp=.5)
    weights = {"direction": 20, "derivative": 20, "warp": 20}
    detail = hybrid_score(95, values, spec(weights, deduplicate=True), explain=True)
    assert detail["score"] == 75
    assert detail["penalties"] == {"direction": 5, "derivative": 5, "warp": 10}
    assert hybrid_score(95, values, spec(weights)) == 65


def test_guard_requires_duration_and_missing_melodic_evidence():
    guard = spec(guard={"lengthRatio": .48, "missingEvidence": .40})
    assert hybrid_score(94, channels(relativeLength=.3, middle=.6), guard) == 55
    assert hybrid_score(94, channels(relativeLength=.3, middle=.2), guard) == 94
    assert hybrid_score(94, channels(relativeLength=.72, middle=.6), guard) == 94


def test_pitch_transposition_and_tempo_reuse_the_production_comparison():
    ref = Reference("ref", contour(MELODY, 150)["points"], 150)
    prepared = prepare_reference(ref)
    config = {"kind": "hybrid", "threshold": 75, "settings": spec({"direction": 20, "transition": 16}, adaptive=True)}
    fixed = contour(MELODY, 300)
    accelerated = contour(MELODY[::2], 260)
    with patch.object(dtw_matcher, "fastdtw", wraps=dtw_matcher.fastdtw) as fastdtw:
        assert compare(fixed, ref, prepared, config) == 100
        assert fastdtw.call_count == 5
        assert compare(accelerated, ref, prepared, config) >= 75
        assert fastdtw.call_count == 10
    previous = dtw_matcher.match_pitch_contours(fixed["points"], ref.points, 300, 150)
    assert compare(fixed, ref, prepared, {"kind": "legacy", "weights": {}, "threshold": 75}) == previous["accuracyScore"]


def test_internal_transition_coverage_and_incorrect_direction():
    ref = Reference("ref", contour(MELODY)["points"], 220)
    shape = prepare_reference(ref)
    complete = collect_features(observe_match(contour(MELODY), ref), shape)
    middle_removed = collect_features(observe_match(contour(np.r_[MELODY[:21], MELODY[39:]]), ref), shape)
    wrong = collect_features(observe_match(contour(-MELODY), ref), shape)
    assert middle_removed["middle"] > complete["middle"] + .10
    assert wrong["direction"] > complete["direction"] + .2
    assert wrong["transition"] > complete["transition"] + .10


def test_ornament_probe_requires_a_prominent_internal_turn():
    assert prominent_turn(np.linspace(0, 2, 60)) is None
    assert 14 <= prominent_turn(MELODY) <= 49
    assert prominent_turn(np.r_[np.zeros(3), 5, np.zeros(56)]) is None


def candidate(name, *, flags=(), exclusions=()):
    return {"segmentId": name, "flags": list(flags), "exclusionReasons": list(exclusions), "contour": contour(MELODY)}


def test_a_count_discrepancy_cannot_shift_category_assignment():
    items = [candidate("a"), candidate("b")]
    assert label_segments(items, ["natural", "fast", "slow"], None)["status"] == "needs_review"
    assert all("category" not in item for item in items)
    review = {"reason": "A planned rendition was skipped", "ordinals": {"a": 1, "b": 3},
              "missingExpected": {"2": "Owner confirmed it was skipped"}}
    assert label_segments(items, ["natural", "fast", "slow"], review)["status"] == "ready_partial"
    assert [item["category"] for item in items] == ["natural", "slow"]
    with pytest.raises(ValueError, match="preserve order"):
        label_segments(items, ["natural", "fast", "slow"], dict(review, ordinals={"a": 3, "b": 1}))


def test_review_can_confirm_an_unvoiced_rendition_without_silently_excluding_it():
    items = [candidate("a", exclusions=["fewer_than_five_voiced_frames"])]
    assert label_segments(items, ["invalid"], None)["status"] == "needs_review"
    approved = label_segments(items, ["invalid"], {"ordinals": {"a": 1}, "reason": "Human mistake confirmed"})
    assert approved["status"] == "ready"
    assert items[0]["category"] == "invalid"


def test_reviewed_boundaries_must_be_ordered_and_inside_the_decoded_waveform():
    assert reviewed_bounds([[0, .25], [.30, 1]], 1000, 1000) == [(0, 250), (300, 1000)]
    for boundaries in ([[0, 2]], [[0, .6], [.5, .9]], [[0, float("nan")]]):
        with pytest.raises(ValueError):
            reviewed_bounds(boundaries, 1000, 1000)


def test_real_m4a_import_keeps_boundaries_labels_and_quality_fields(tmp_path: Path):
    rate = 22050
    t = np.arange(rate) / rate
    take = .4 * np.sin(2 * np.pi * 210 * t)
    audio = np.r_[np.zeros(rate // 2), take, np.zeros(rate * 2), take, np.zeros(rate // 2)]
    wav, m4a = tmp_path / "original.wav", tmp_path / "fixture.m4a"
    sf.write(wav, audio, rate)
    subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(wav), "-c:a", "aac", str(m4a)],
                   check=True, capture_output=True, timeout=30)
    item = {"filename": m4a.name, "trope": "x", "label": "valid", "expectedPerformances": 2}
    report = segment_source(m4a, item, ["natural", "faster"], "independent-fixture", tmp_path / "output", None)
    assert report["status"] == "ready"
    assert report["sourceSha256"] == sha256(m4a)
    assert report["durationSeconds"] >= 5
    first, second = report["segments"]
    assert (first["category"], second["category"]) == ("natural", "faster")
    assert second["startSeconds"] > first["endSeconds"] + 1
    assert all(v["partition"] == "independent-test" and v["voicedFrameCount"] > 10 for v in report["segments"])


def make_frozen(tmp_path):
    path = tmp_path / "frozen.json"
    manifest = read_json(MANIFEST)
    tropes = list(dict.fromkeys(row["trope"] for row in manifest["recordings"]))
    write_json(path, {"schemaVersion": 1, "codeSha256": scoring_fingerprints(), "tropeIds": tropes,
                      "development": {"selection": "phase2-training-folds-only", "knownRecordingSha256": []}})
    return path, manifest, tropes


def test_inventory_reports_pending_recordings_without_importing_any(tmp_path):
    directory = tmp_path / "input"
    initialize(directory)
    path, manifest, tropes = make_frozen(tmp_path)
    validate_manifest(manifest, tropes)
    assert len(inventory(directory, manifest)["missingFiles"]) == 10
    report = prepare(directory, path, tmp_path / "result")
    assert report["status"] == "pending_recordings"
    assert report["sources"] == []
    with pytest.raises(ValueError, match="Resolve independent"):
        validated_performances(report, path)
    frozen = load_frozen(path)
    frozen["codeSha256"]["dsp/dtw_matcher.py"] = "different"
    write_json(path, frozen)
    with pytest.raises(ValueError, match="original scoring"):
        load_frozen(path)


def test_independent_import_rejects_duplicate_or_development_sources(tmp_path):
    directory = tmp_path / "input"
    initialize(directory)
    frozen, manifest, _ = make_frozen(tmp_path)
    for item in manifest["recordings"]:
        (directory / "incoming" / item["filename"]).write_bytes(b"same source")
    with pytest.raises(ValueError, match="duplicate source audio"):
        prepare(directory, frozen, tmp_path / "result")
    for index, item in enumerate(manifest["recordings"]):
        (directory / "incoming" / item["filename"]).write_bytes(bytes([index]))
    locked = read_json(frozen)
    locked["development"]["knownRecordingSha256"] = [sha256(directory / "incoming" / manifest["recordings"][0]["filename"])]
    write_json(frozen, locked)
    with pytest.raises(ValueError, match="development recording"):
        prepare(directory, frozen, tmp_path / "result")


def test_validation_rechecks_category_order_and_independent_partition(tmp_path):
    frozen, manifest, _ = make_frozen(tmp_path)
    sources = []
    for index, definition in enumerate(manifest["recordings"]):
        segments = [dict(candidate(f"{index}-{ordinal}"), category=category, expectedOrdinal=ordinal,
                         label=definition["label"], filename=definition["filename"], tropeId=definition["trope"],
                         partition="independent-test", nonPerformanceReason=None)
                    for ordinal, category in enumerate(manifest["categories"][definition["label"]], 1)]
        sources.append(dict(definition, status="ready", sourceSha256=str(index), segments=segments, missingExpected={}))
    report = {"status": "ready", "frozenSha256": sha256(frozen), "manifest": manifest,
              "manifestSha256": sha256(MANIFEST), "sources": sources, "expectedPerformances": 150}
    assert len(validated_performances(report, frozen)) == 150
    sources[0]["segments"][0]["category"] = "unreviewed_variation"
    with pytest.raises(ValueError, match="expected label"):
        validated_performances(report, frozen)
    sources[0]["segments"][0].update(category="natural", partition="train")
    with pytest.raises(ValueError, match="declared source"):
        validated_performances(report, frozen)


def test_independent_metrics_separate_human_mistakes_and_wrong_tropes():
    refs = {"single": {name: Reference(name, contour(value)["points"], 220)
                       for name, value in (("a", MELODY), ("b", -MELODY))}}
    shapes = {"single": {name: prepare_reference(ref) for name, ref in refs["single"].items()}}
    config = {"kind": "legacy", "threshold": 75, "weights": {}, "referenceMethod": "single"}
    samples = [("1", "a", "valid", "natural", MELODY), ("2", "b", "valid", "faster", -MELODY),
               ("3", "a", "invalid", "missing_ending", MELODY)]
    rows = [row for sid, actual, label, category, value in samples for row in score_one(
        {"segmentId": sid, "tropeId": actual, "label": label, "category": category, "contour": contour(value)},
        references=refs, shapes=shapes, configurations={"A": config})]
    summary = summarize_independent(rows, ["a", "b"])
    assert summary["humanMistakes"]["fp"] == 1
    assert summary["wrongTrope"]["fp"] + summary["wrongTrope"]["tn"] == 2
    assert summary["classification"]["total"] == 2
    assert summary["byCategory"]["missing_ending"]["role"] == "human_invalid"
    assert list(summary["highThresholds"]) == ["90", "95", "97", "98", "99"]


def test_frozen_spec_roundtrips_and_vector_scores_match_scalar_diagnostics():
    a, b = channels(direction=.3, relativeLength=.5), channels(direction=.8, relativeLength=.9)
    settings = spec({"direction": 20}, tolerance={"direction": .14}, cap=14)
    restored = json.loads(json.dumps(settings, sort_keys=True))
    scores = hybrid_score(np.array([90, 90]), {key: np.array([a[key], b[key]]) for key in a}, restored)
    assert list(scores) == [hybrid_score(90, values, settings, explain=True)["score"] for values in (a, b)]
