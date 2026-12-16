import asyncio
import json
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
import soundfile as sf

from dsp import dtw_matcher
from experiments.dba.benchmark import Reference
from experiments.dba.common import read_json
from experiments.lab.common import FROZEN, PHASE1, local_file
from experiments.lab.compare import comparison, coverage_view
from experiments.lab.coverage_audit import retime
from experiments.lab.dashboard import Dashboard, create_app
from experiments.lab.pitch import HOP, Track, summarize, track_audio
from experiments.lab.profile import request
from experiments.lab.qa import inspect, markdown
from experiments.lab.references import Catalog, PreparedCache, generate, validate_reference
from experiments.phase2.features import observe_match
from experiments.phase3.hybrid import collect_features, compare, prepare_reference, spec


RATE = 22050
SHAPE = np.interp(np.linspace(0, 1, 61), [0, .2, .38, .56, .75, 1], [-2, 1, 4, -1, 2, -2])


def contour(shape, tonic=190):
    return {"tonicF0Hz": tonic, "points": [{"timestampMs": index * 23, "f0Hz": tonic * 2 ** (pitch / 12),
                                          "semitoneRel": float(pitch), "confidence": .9, "isVoiced": True}
                                         for index, pitch in enumerate(shape)]}


def reference(shape=SHAPE, tonic=190):
    return Reference("test-reference", contour(shape, tonic)["points"], tonic)


def steady_track(*, silent=False):
    audio = (.3 * np.sin(2 * np.pi * 190 * np.arange(22 * HOP) / RATE)).astype(np.float32)
    if silent:
        audio[8 * HOP:12 * HOP] = 0
    f0 = np.full(22, 190.)
    voiced = np.ones(22, dtype=bool)
    confidence = np.full(22, .9)
    rms = np.full(22, .2)
    if silent:
        rms[9:11] = .0003
    return Track(audio, RATE, 0, f0, voiced, confidence, rms)


def test_octave_repair_requires_an_actual_jump_and_waveform_support():
    steady = steady_track()
    assert not summarize(steady, "octave")["repairs"]["octaveCandidates"]
    steady.f0[10] = 380
    result = summarize(steady, "octave")
    assert result["repairs"]["octaveFrames"] == [10]
    assert result["contour"]["points"][10]["f0Hz"] == 190
    track = steady_track()
    track.f0[8:14] = 380
    assert not summarize(track, "octave")["repairs"]["octaveFrames"]


def test_gap_repair_rejects_silence_and_disagreeing_f0():
    track = steady_track()
    track.voiced[9:11] = False
    track.f0[9:11] = 0
    assert summarize(track, "gaps")["repairs"]["bridgedFrames"] == [9, 10]
    silent = steady_track(silent=True)
    silent.voiced[9:11] = False
    assert not summarize(silent, "gaps")["repairs"]["bridgedFrames"]
    track.voiced[9:11] = True
    track.confidence[9:11] = .12
    track.f0[9:11] = 240
    assert not summarize(track, "gaps")["repairs"]["bridgedFrames"]


def test_adaptive_confidence_honors_periodicity_and_local_pitch():
    raw = steady_track()
    raw.confidence[9:12] = .10
    analysis = summarize(raw, "adaptive")
    assert analysis["repairs"]["adaptiveFrames"] == [9, 10, 11]
    raw.f0[9:12] = 400
    assert summarize(raw, "adaptive")["repairs"]["adaptiveFrames"] == []


def test_silent_contour_and_invalid_audio():
    track = track_audio(np.zeros(4096, dtype=np.float32), RATE)
    assert summarize(track, "combined")["voicedFrames"] == 0
    assert summarize(track, "combined")["contour"]["tonicF0Hz"] == 220
    with pytest.raises(ValueError, match="finite mono"):
        track_audio(np.array([float("nan")]), RATE)


def test_reference_versions_activation_and_content_verification(tmp_path):
    catalog = Catalog(tmp_path / "catalog")
    r1, r2 = reference(), reference(SHAPE + 1)
    catalog.add("sample", "single", "v1", r1)
    catalog.add("sample", "single", "v2", r2, teaching_audio="lesson.wav")
    catalog.activate("sample", "single", "v2")
    assert catalog.load("sample", "single")["teachingAudio"] == "lesson.wav"
    catalog.activate("sample", "single", "v1")
    assert catalog.load("sample", "single")["reference"]["points"] == r1.points
    with pytest.raises(FileExistsError):
        catalog.add("sample", "single", "v1", r2)
    with pytest.raises(ValueError, match="Invalid identifier"):
        catalog.load("../private", "single", "v1")
    stored = tmp_path / "catalog" / "sample" / "single" / "v2.json"
    stored.write_text(stored.read_text(encoding="utf8").replace('"voicedFrames": 61', '"voicedFrames": 60'), encoding="utf8")
    with pytest.raises(ValueError, match="immutable version"):
        catalog.load("sample", "single", "v2")
    with pytest.raises(ValueError, match="fewer"):
        validate_reference(Reference("short", r1.points[:4], 190))


def test_cache_respects_reference_contents_and_bounds():
    cache = PreparedCache(capacity=1)
    original, changed = reference(), reference(SHAPE + .5)
    prepared = cache.get(original)
    assert cache.get(original) is prepared
    assert cache.get(changed) is not prepared
    assert cache.get(original) is not prepared


def test_generation_excludes_test_audio_and_rejects_an_independent_training_label(tmp_path):
    train, test = tmp_path / "train.wav", tmp_path / "test.wav"
    train.write_bytes(b"train")
    test.write_bytes(b"test")
    manifest = {"tropeId": "new-trope", "recordings": [{"file": train.name, "partition": "train"},
                                                       {"file": test.name, "partition": "test"}]}
    catalog = Catalog(tmp_path / "catalog")
    with patch("experiments.lab.references.convert_full_audio") as decode, patch(
            "experiments.lab.references.extract_pitch_contour", return_value=contour(SHAPE)):
        result = generate(catalog, manifest, tmp_path, "single", "v1")
    assert decode.call_count == 1 and decode.call_args.args[0] == train
    assert result["voicedFrames"] == len(SHAPE)
    independent = tmp_path / "local_VALID_TEST.m4a"
    independent.write_bytes(b"independent")
    manifest["recordings"][0]["file"] = independent.name
    with pytest.raises(ValueError, match="reserved"):
        generate(catalog, manifest, tmp_path, "single", "v2")


def test_shared_scores_equal_reference_paths_without_extra_dtw():
    user, ref = contour(SHAPE * .8, 260), reference()
    configs = {"A": {"kind": "legacy", "weights": {}, "threshold": 75, "referenceMethod": "single"},
               "I": {"kind": "legacy", "weights": {"warp": 24}, "threshold": 70, "referenceMethod": "single"},
               "Hybrid": {"kind": "hybrid", "settings": spec({"middle": 32}), "threshold": 71,
                          "referenceMethod": "single"}}
    prepared = prepare_reference(ref)
    expected = {name: compare(user, ref, prepared, c) for name, c in configs.items()}
    with patch.object(dtw_matcher, "fastdtw", wraps=dtw_matcher.fastdtw) as calls:
        scores, results = comparison(user, {"single": ref}, configs)
        assert calls.call_count == 5
    assert {name: result["score"] for name, result in scores.items()} == expected
    assert results["single"][0].calls == 5


def test_coverage_distinguishes_internal_loss_from_uniform_tempo():
    ref = reference()
    normal = contour(SHAPE)
    missing = contour(np.r_[SHAPE[:22], SHAPE[41:]])
    shape = prepare_reference(ref)
    def weakest(sample):
        obs = observe_match(sample, ref)
        _, support = collect_features(obs, shape, include_support=True)
        view = coverage_view(obs.alignment, shape, support)
        assert view["path"][0] == [0, 0] and view["path"][-1] == [1, 1]
        return min(s["support"] for s in view["sections"] if s["support"] is not None)
    assert weakest(retime(normal, .68)) > weakest(missing)
    assert weakest(retime(normal, 1.45)) > weakest(missing)


def test_quality_reports_every_file_and_exact_cross_partition_overlap(tmp_path):
    wav = tmp_path / "wav"
    wav.mkdir()
    signal = np.zeros(5000, dtype=np.float32)
    for name in ("src", "left", "right"):
        sf.write(wav / f"{name}.wav", signal, RATE)
    items = [{"segmentId": sid, "partition": split, "startSeconds": a, "endSeconds": b}
             for sid, split, a, b in (("left", "train", 0, .2), ("right", "test", .21, .45))]
    rows = inspect({"sources": [{"sourceId": "src", "expectedPerformances": 3, "validPerformanceCount": 2, "segments": items}],
                    "missingFiles": ["Missing.m4a"], "unlistedAudio": ["Extra.m4a"]}, wav)
    assert len(rows) == 6 and sum("partition_overlap" in row["flags"] for row in rows) == 2
    assert "הקלטת מקור חסרה" in markdown(rows)
    with pytest.raises(ValueError, match="inside"):
        local_file(wav, "../private.wav")


@pytest.mark.skipif(not FROZEN.is_file(), reason="private development fixture not available")
def test_dashboard_archive_score_and_route_consistency():
    lab = Dashboard()
    app = create_app(lab)
    trope, sample = "seed-taam-shnei-gerishin", "source-04-001"
    analysis = lab.analyze(trope, sample, "frozen")
    expected = read_json(PHASE1 / "benchmark-test.json")["rows"]
    baseline = next(row for row in expected if row["method"] == "single" and row["segmentId"] == sample and row["targetTropeId"] == trope)
    assert analysis["scores"]["A"]["score"] == baseline["accuracyScore"]
    assert analysis["scores"]["I"]["score"] == 81.3
    assert analysis["scores"]["J"]["method"] == "dba"
    assert analysis["views"]["single"]["coverage"]["path"][0] == [0, 0]
    status, library_body = asyncio.run(request(app, "GET", "/api/library"))
    assert status == 200
    library_payload = json.loads(library_body)
    owner_attempts = [a for a in library_payload["attempts"] if a["dataset"] == "owner-split"]
    assert len(owner_attempts) == 100
    assert sum(1 for a in owner_attempts if a["partition"] == "train") == 47
    assert sum(1 for a in owner_attempts if a["partition"] == "test") == 53
    owner_ids = {a["id"] for a in owner_attempts}
    assert "source-04-006" not in owner_ids
    assert "source-06-003" not in owner_ids
    assert all(c.get("segmentId") not in {"source-04-006", "source-06-003"} for c in library_payload["cases"])
    for keep_id in ("source-01-002", "source-03-001", "source-06-009"):
        assert keep_id in owner_ids
    assert asyncio.run(request(app, "GET", "/audio/attempt", query=b"attempt=source-04-006"))[0] == 404
    assert asyncio.run(request(app, "GET", "/audio/attempt", query=b"attempt=source-06-003"))[0] == 404
    assert asyncio.run(request(app, "GET", "/audio/attempt", query=b"attempt=..%2Fx"))[0] == 404
    assert asyncio.run(request(app, "GET", "/audio/reference", query=b"trope=seed-taam-sof-pasuk"))[0] == 200


@pytest.mark.skipif(not FROZEN.is_file() or not (PHASE1.parent / "phase3" / "independent" / "independent-segmentation.json").is_file(),
                    reason="private independent fixture not available")
def test_dashboard_exposes_independent_valid_and_invalid_recordings():
    lab = Dashboard()
    app = create_app(lab)
    lib = lab.library()
    ind_attempts = [a for a in lib["attempts"] if a["dataset"] == "independent"]
    assert len(ind_attempts) == 150
    assert sum(1 for a in ind_attempts if a["label"] == "valid") == 115
    assert sum(1 for a in ind_attempts if a["label"] == "invalid") == 35

    # Inspect one invalid independent take (missing_beginning on ZAKEF_KATON)
    analysis = lab.analyze("seed-taam-zaqef-qaton", "independent-04-004", "frozen")
    assert analysis["attempt"] == "independent-04-004"
    assert "I" in analysis["scores"] and "Hybrid" in analysis["scores"]
    assert asyncio.run(request(app, "GET", "/audio/attempt", query=b"attempt=independent-04-004"))[0] == 200
