from copy import deepcopy
import json
from pathlib import Path
import subprocess

from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np
import pytest
import soundfile as sf

from dsp.dba_builder import DBAParameters, build_dba, format_contour, voiced_semitones
from dsp.dtw_matcher import match_pitch_contours
from dsp.normalizer import compute_median_tonic, normalize_to_semitones
from dsp.pitch_extractor import _load_audio
from experiments.dba import benchmark
from experiments.dba.common import HERE, read_json, valid_segments, validate_partitions
from experiments.dba.generate import generate_templates
from experiments.dba.prepare import convert_full_audio, segment_audio
from main import ScoreAttemptPayload, score_attempt


MELODY = [-2, -2, 0, 3, 3, 0, -1, -1, -1]


def contour(values, tonic=220.0):
    points = []
    for index, value in enumerate(values):
        voiced = value is not None
        points.append({"timestampMs": index * 23, "isVoiced": voiced,
                       "semitoneRel": float(value) if voiced else 0.0,
                       "f0Hz": tonic * 2 ** (value / 12) if voiced else 0.0})
    return {"points": points, "tonicF0Hz": tonic, "sampleRate": 22050, "durationMs": len(points) * 23}


def test_identical_dba_converges_in_one_iteration():
    result = build_dba([MELODY, MELODY, MELODY])
    assert np.array_equal(result.values, MELODY)
    assert result.converged
    assert result.mean_step_semis == (0.0,)


def test_single_contour_keeps_every_frame():
    result = build_dba([MELODY])
    assert np.array_equal(result.values, MELODY)
    assert result.retained_indices == (0,)
    assert result.mean_step_semis == ()


def test_dba_aligns_nonlinear_tempo_and_preserves_transition():
    alternate_tempo = [-2] * 6 + [0, 3, 3, 0, -1, -1, -1]
    faster = [-2, 0, 3, 0, -1]
    result = build_dba([MELODY, alternate_tempo, faster])
    assert len(result.values) == len(MELODY)
    assert np.array_equal(result.values, MELODY)


def test_dba_preserves_normalized_pitch_across_vocal_registers():
    normalized = []
    for singer in [120, 230, 300]:
        f0 = singer * 2 ** (np.asarray(MELODY) / 12)
        voiced = np.ones(f0.shape, dtype=bool)
        normalized.append(normalize_to_semitones(f0, compute_median_tonic(f0, voiced), voiced))
    result = build_dba(normalized)
    np.testing.assert_allclose(result.values, normalized[0])


@pytest.mark.parametrize("sequences", [[], [[]], [[1], [float('nan')]], [[float('inf')]], [[[1, 2]]], [["x"]]])
def test_invalid_contours_raise(sequences):
    with pytest.raises(ValueError, match="contour|Contour"):
        build_dba(sequences)


@pytest.mark.parametrize("kwargs", [dict(max_iterations=0), dict(tolerance=-1), dict(radius=0)])
def test_invalid_parameters_raise(kwargs):
    with pytest.raises(ValueError, match="parameters"):
        DBAParameters(**kwargs)


def test_dba_filters_a_consistently_extreme_outlier():
    result = build_dba([MELODY, [v + 0.1 for v in MELODY], [v + 0.2 for v in MELODY], [22] * len(MELODY)])
    assert result.retained_indices == (0, 1, 2)
    np.testing.assert_allclose(result.values, np.asarray(MELODY) + 0.1)


def test_dba_determinism_and_iteration_limit():
    params = DBAParameters(max_iterations=1, tolerance=0)
    sequences = [MELODY, [value + 0.35 for value in MELODY]]
    first = build_dba(sequences, params)
    second = build_dba(sequences, params)
    assert np.array_equal(first.values, second.values)
    assert first.anchor_index == second.anchor_index
    assert first.mean_step_semis == second.mean_step_semis
    assert len(first.mean_step_semis) == 1
    assert not first.converged


def test_serialized_dba_matches_original_scoring_and_timing():
    anchor = contour((MELODY + [None]) * 3 + MELODY)
    values = voiced_semitones(anchor)
    template = json.loads(json.dumps(format_contour(build_dba([values, values]), anchor), allow_nan=False))
    assert [point["timestampMs"] for point in template["points"]] == [point["timestampMs"] for point in anchor["points"]]
    assert [point["isVoiced"] for point in template["points"]] == [point["isVoiced"] for point in anchor["points"]]
    assert template["durationMs"] == anchor["durationMs"]

    for performance in (anchor, contour(MELODY * 2, tonic=310), contour(MELODY[:7])):
        expected = match_pitch_contours(performance["points"], anchor["points"],
                                        performance["tonicF0Hz"], anchor["tonicF0Hz"])
        assert score_attempt(ScoreAttemptPayload(
            userContour=performance, referenceContour=template, referenceTonicF0=template["tonicF0Hz"],
        )) == expected
        assert score_attempt(ScoreAttemptPayload(
            userContour=performance, referenceContour=anchor["points"], referenceTonicF0=anchor["tonicF0Hz"],
        )) == expected


def partition_fixture():
    manifest = read_json(HERE / "manifest.json")
    manifest["tropeIds"] = {"example": "test-trope"}
    manifest["partitionCycles"]["reference_candidates"] = ["train", "train", "validation", "train", "train"]
    sources = []
    for source_id, group in (("ref", "reference_candidates"), ("held", "held_out_session")):
        cycle = manifest["partitionCycles"][group]
        sources.append({"group": group, "tropeId": "test-trope", "sha256": source_id, "status": "segmented",
                        "segments": [{"segmentId": f"{source_id}-{i}", "partition": part, "tropeId": "test-trope",
                                      "contour": contour(MELODY), "exclusionReasons": [],
                                      "startSeconds": i * 2, "endSeconds": i * 2 + 1}
                                     for i, part in enumerate(cycle)]})
    return {"manifest": manifest, "sources": sources, "unlistedAudioFiles": []}


def test_templates_and_fallback_are_independent_of_held_out_contours():
    report = partition_fixture()
    original = generate_templates(report, DBAParameters(), "v1", "2026-12-16")
    for source in report["sources"]:
        for segment in source["segments"]:
            if segment["partition"] != "train":
                segment["contour"] = contour([20] * 50)
    assert generate_templates(report, DBAParameters(), "v1", "2026-12-16") == original
    template = original["templates"]["test-trope"]
    assert set(template["sourceSegmentIds"]) == {"ref-0", "ref-1", "ref-3", "ref-4"}
    assert template["trainingMedoidSegmentId"] in template["sourceSegmentIds"]
    assert benchmark.references_for_trope("test-trope", valid_segments(report, "train"), original, {})
    corrupt = deepcopy(original)
    corrupt["templates"]["test-trope"]["sourceSegmentIds"][0] = "held-0"
    with pytest.raises(ValueError, match="provenance"):
        benchmark.references_for_trope("test-trope", valid_segments(report, "train"), corrupt, {})


@pytest.mark.parametrize("problem", ["same_source", "same_id", "overlap", "test_as_train"])
def test_partition_validation_rejects_leakage(problem):
    report = partition_fixture()
    source, held = report["sources"]
    if problem == "same_source":
        held["sha256"] = source["sha256"]
    elif problem == "same_id":
        held["segments"][0]["segmentId"] = source["segments"][0]["segmentId"]
    elif problem == "overlap":
        source["segments"][1]["startSeconds"] = 0.5
    else:
        held["segments"][0]["partition"] = "train"
    with pytest.raises(ValueError):
        validate_partitions(report)


def test_segmentation_preserves_internal_pause_and_detects_phrases():
    rate = 22050
    sound = np.full(rate // 2, .25)
    pause = np.zeros(rate // 3)
    silence = np.zeros(2 * rate)
    y = np.concatenate([silence, sound, pause, sound, silence, sound, silence])
    bounds, *_ = segment_audio(y, rate)
    assert len(bounds) == 2
    assert bounds[0][0] < 2 * rate
    assert (bounds[0][1] - bounds[0][0]) / rate > 1.33
    assert (bounds[1][1] - bounds[1][0]) / rate < 0.75


def test_offline_ffmpeg_keeps_audio_past_production_limit(tmp_path: Path):
    input_wav = tmp_path / "input.wav"
    m4a = tmp_path / "source.m4a"
    output = tmp_path / "full.wav"
    rate = 22050
    audio = np.zeros(rate * 63)
    audio[-rate:] = 0.5 * np.sin(2 * np.pi * 220 * np.arange(rate) / rate)
    sf.write(input_wav, audio, rate)
    subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(input_wav), "-c:a", "aac", str(m4a)],
                   check=True, capture_output=True, timeout=30)
    convert_full_audio(m4a, output)
    result, sample_rate = sf.read(output)
    production, _ = _load_audio(str(m4a), rate)
    assert sample_rate == rate
    assert len(result) / rate >= 63
    assert np.max(np.abs(result[-rate:])) > .25
    assert len(production) == rate * 60
