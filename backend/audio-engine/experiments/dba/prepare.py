"""Decode complete recordings, segment by sustained silence, and extract pYIN."""

import argparse
from collections import Counter
from pathlib import Path
import subprocess
from time import perf_counter
from unittest.mock import patch

from imageio_ffmpeg import get_ffmpeg_exe
import librosa
import numpy as np
from scipy.ndimage import median_filter
import soundfile as sf

from dsp.pitch_extractor import extract_pitch_contour
from .common import DATASET, HERE, OUTPUT, read_json, sha256, write_json


SAMPLE_RATE = 22050
HOP_LENGTH = 512


def convert_full_audio(source, target):
    subprocess.run(
        [get_ffmpeg_exe(), "-v", "error", "-nostdin", "-y", "-i", str(source), "-vn",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(target)],
        check=True, capture_output=True, text=True, timeout=300,
    )


def segment_audio(audio, sample_rate, min_gap_seconds=1.0, threshold_adjustment_db=0.0):
    """Return padded sample bounds and the energy trace used to detect them."""
    hop = round(sample_rate * 0.01)
    padding = round(sample_rate * 0.09)
    blocks = np.pad(audio, (0, -len(audio) % hop)).reshape(-1, hop)
    rms = np.sqrt(np.mean(np.square(blocks), axis=1))
    energy_db = 20 * np.log10(np.maximum(median_filter(rms, size=5), 1e-8))
    if not energy_db.size:
        return [], energy_db, -55.0, hop
    threshold = max(-60.0, float(np.quantile(energy_db, 0.95)) - 29.0 + threshold_adjustment_db)
    active = np.flatnonzero(energy_db > threshold)
    if not len(active):
        return [], energy_db, threshold, hop
    split_at = np.flatnonzero((np.diff(active) - 1) * hop >= min_gap_seconds * sample_rate) + 1
    groups = np.split(active, split_at)
    bounds = [(max(0, int(group[0]) * hop - padding),
               min(len(audio), (int(group[-1]) + 1) * hop + padding)) for group in groups]
    return bounds, energy_db, threshold, hop


def prepare_segment(audio, sample_rate, path):
    sf.write(path, audio, sample_rate, subtype="PCM_16")
    started = perf_counter()
    # Preserve the production extractor, recording the nested pYIN time separately.
    pyin_ms = None
    real_pyin = librosa.pyin

    def measure_pyin(*args, **kwargs):
        nonlocal pyin_ms
        start = perf_counter()
        result = real_pyin(*args, **kwargs)
        pyin_ms = (perf_counter() - start) * 1000
        return result

    with patch.object(librosa, "pyin", measure_pyin):
        contour = extract_pitch_contour(str(path), target_sr=sample_rate, hop_length=HOP_LENGTH)
    extraction_ms = (perf_counter() - started) * 1000
    points = contour["points"]
    voiced = [point for point in points if point["isVoiced"]]
    values = np.asarray([point["semitoneRel"] for point in voiced])
    density = len(voiced) / max(1, len(points))
    confidence = float(np.median([p["confidence"] for p in voiced])) if voiced else None
    exclusions = []
    flags = []
    if len(voiced) < 5:
        exclusions.append("fewer_than_five_voiced_frames")
    if not np.all(np.isfinite(values)):
        exclusions.append("non_finite_pitch")
    if density < 0.45:
        flags.append("low_voiced_density")
    if confidence is not None and confidence < 0.5:
        flags.append("low_voiced_confidence")
    if len(voiced) and len(voiced) < 12:
        flags.append("short_voiced_run")
    if np.any(np.abs(np.diff(values)) >= 7):
        flags.append("abrupt_pitch_jump")
    if np.any(np.abs(audio) >= .999):
        flags.append("possible_clipping")
    if len(audio) / sample_rate > 7:
        flags.append("long_segment_review_for_merged_renditions")
    return {
        "contour": contour,
        "voicedFrameCount": len(voiced),
        "voicedFrameDensity": density,
        "medianVoicedConfidence": confidence,
        "flags": flags,
        "exclusionReasons": exclusions,
        "extractionMs": extraction_ms,
        "pyinMs": pyin_ms,
    }


def prepare_dataset(dataset, output, min_gap, manifest_path):
    manifest = read_json(manifest_path)
    source_manifest = read_json(dataset / "manifest.json")
    output.mkdir(parents=True, exist_ok=True)
    wav_dir = output / "wav"
    wav_dir.mkdir(exist_ok=True)
    listed = [entry["file"] for entry in source_manifest]
    if len(set(listed)) != len(listed) or any(Path(name).name != name for name in listed):
        raise ValueError("Source manifest must contain distinct, local filenames")
    report = {
        "manifest": manifest,
        "sampleRate": SAMPLE_RATE,
        "hopLength": HOP_LENGTH,
        "minimumGapSeconds": min_gap,
        "unlistedAudioFiles": sorted(path.name for path in dataset.glob("*.m4a") if path.name not in listed),
        "sources": [],
    }
    for index, entry in enumerate(source_manifest, start=1):
        file = dataset / entry["file"]
        source_id = f"source-{index:02d}"
        label = entry.get("trope", entry.get("provisional_trope"))
        trope_id = manifest["tropeIds"][label]
        cycle = manifest["partitionCycles"][entry["group"]]
        source = {"sourceId": source_id, "file": file.name, "tropeId": trope_id,
                  "group": entry["group"], "expectedPerformances": entry.get("expected_performances"),
                  "segments": []}
        settings = manifest.get("segmentationOverridesByGroup", {}).get(entry["group"], {})
        gap = settings.get("minimumGapSeconds", min_gap)
        adjustment = settings.get("thresholdAdjustmentDb", 0.0)
        if gap < 0.2:
            raise ValueError(f"Minimum gap too short for boundary padding: {source_id}")
        source.update(minimumGapSeconds=gap, thresholdAdjustmentDb=adjustment)
        report["sources"].append(source)
        full_wav = wav_dir / f"{source_id}.wav"
        try:
            source["sha256"] = sha256(file)
            start = perf_counter()
            convert_full_audio(file, full_wav)
            source["decodeMs"] = (perf_counter() - start) * 1000
            audio, rate = sf.read(full_wav, dtype="float32")
            source["durationSeconds"] = len(audio) / rate
            bounds, energy, threshold, hop = segment_audio(audio, rate, gap, adjustment)
            np.savez_compressed(wav_dir / f"{source_id}-energy.npz", energy=energy, threshold=threshold, hop=hop)
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            source.update(status="error", error=str(error))
            print(f"{source_id}: {error}", flush=True)
            continue
        source["status"] = "segmented" if bounds else "no_renditions_detected"
        source["silenceThresholdDbfs"] = threshold
        print(f"{source_id}: {len(audio) / rate:.2f}s, {len(bounds)} candidates", flush=True)
        for ordinal, (start, end) in enumerate(bounds):
            segment_id = f"{source_id}-{ordinal + 1:03d}"
            segment = {"segmentId": segment_id, "tropeId": trope_id, "sourceFile": file.name,
                       "startSeconds": start / rate, "endSeconds": end / rate,
                       "durationSeconds": (end - start) / rate, "partition": cycle[ordinal % len(cycle)]}
            try:
                segment.update(prepare_segment(audio[start:end], rate, wav_dir / f"{segment_id}.wav"))
            except (OSError, ValueError, RuntimeError) as error:
                segment.update(flags=["extraction_failure"], exclusionReasons=["pitch_extraction_failed"],
                               error=str(error), contour=None, voicedFrameCount=None,
                               voicedFrameDensity=None, medianVoicedConfidence=None)
            source["segments"].append(segment)
        counts = Counter("excluded" if segment["exclusionReasons"] else segment["partition"]
                         for segment in source["segments"])
        valid_count = len(source["segments"]) - counts["excluded"]
        expected = source["expectedPerformances"]
        source.update(detectedSegmentCount=len(bounds), validPerformanceCount=valid_count,
                      countByPartition=dict(counts), validMinusExpected=valid_count - expected if expected is not None else None)
    report["counts"] = dict(Counter(
        "excluded" if segment["exclusionReasons"] else segment["partition"]
        for source in report["sources"] for segment in source["segments"]
    ))
    write_json(output / "segmentation.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--manifest", type=Path, default=HERE / "manifest.json")
    parser.add_argument("--min-gap", type=float, default=1.0)
    args = parser.parse_args()
    if args.min_gap < 0.2:
        parser.error("minimum gap must be at least 0.2 seconds to allow boundary padding")
    report = prepare_dataset(args.dataset, args.output, args.min_gap, args.manifest)
    print(report["counts"])
    if report["unlistedAudioFiles"] or any(source["status"] != "segmented" for source in report["sources"]):
        raise SystemExit("Dataset incomplete; see segmentation.json")


if __name__ == "__main__":
    main()
