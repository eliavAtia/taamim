"""Initialize, segment, and validate the independent evaluation recordings."""

import argparse
from collections import Counter
from math import isfinite
from pathlib import Path
import shutil
import subprocess

import numpy as np
import soundfile as sf

from experiments.dba.common import read_json, sha256, write_json
from experiments.dba.prepare import SAMPLE_RATE, convert_full_audio, prepare_segment, segment_audio
from .collect import INDEPENDENT, PHASE3
from .freeze import load_frozen


MANIFEST = Path(__file__).resolve().with_name("independent-manifest.json")
REVIEW_FLAGS = {"long_segment_review_for_merged_renditions"}


def initialize(directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "incoming").mkdir(exist_ok=True)
    target = directory / "manifest.json"
    if not target.exists():
        shutil.copyfile(MANIFEST, target)


def validate_manifest(manifest, tropes):
    if manifest["partition"] != "independent-test" or manifest["schemaVersion"] != 1:
        raise ValueError("Only the independent test partition is supported")
    recordings = manifest["recordings"]
    names = [row["filename"] for row in recordings]
    if (len({name.casefold() for name in names}) != len(names)
            or any(Path(name).name != name or Path(name).suffix.lower() != ".m4a" for name in names)):
        raise ValueError("Manifest filenames must be distinct local M4A files")
    pairs = Counter((row["trope"], row["label"]) for row in recordings)
    if pairs != Counter((trope, label) for trope in tropes for label in ("valid", "invalid")):
        raise ValueError("Each trope needs a valid and an invalid recording")
    if any(row["expectedPerformances"] != len(manifest["categories"][row["label"]]) for row in recordings):
        raise ValueError("Expected counts disagree with category order")
    if sum(row["expectedPerformances"] for row in recordings) != manifest["expectedTotal"]:
        raise ValueError("Recorded expected counts do not match the manifest total")


def label_segments(segments, categories, review):
    """Map ordinals only when boundaries are credible, or require an explicit disposition."""
    expected = set(range(1, len(categories) + 1))
    if review is None:
        if len(segments) != len(categories) or any(
                item["exclusionReasons"] or REVIEW_FLAGS.intersection(item["flags"]) for item in segments):
            return {"status": "needs_review", "missingExpected": {}, "adjudicated": False}
        assignments = {item["segmentId"]: index for index, item in enumerate(segments, 1)}
        excluded, missing = {}, {}
    else:
        if not isinstance(review.get("reason"), str) or not review["reason"].strip():
            raise ValueError("A reviewed source requires a description of the boundary/count discrepancy")
        assignments, excluded = review["ordinals"], review.get("nonPerformance", {})
        missing = {int(key): reason for key, reason in review.get("missingExpected", {}).items()}
        candidates = {segment["segmentId"] for segment in segments}
        if set(assignments) & set(excluded) or set(assignments) | set(excluded) != candidates:
            raise ValueError("Every detected candidate requires one explicit disposition")
        ordered = [assignments[item["segmentId"]] for item in segments if item["segmentId"] in assignments]
        if any(type(ordinal) != int for ordinal in ordered):
            raise ValueError("Expected indices must be integers")
        if ordered != sorted(set(ordered)) or set(ordered) & set(missing) or set(ordered) | set(missing) != expected:
            raise ValueError("Review must preserve order and account for every planned performance")
        if any(not isinstance(reason, str) or not reason.strip() for reason in [*excluded.values(), *missing.values()]):
            raise ValueError("Every non-performance or missing performance requires a reason")
    for item in segments:
        sid = item["segmentId"]
        ordinal = assignments.get(sid)
        item.update(expectedOrdinal=ordinal, category=categories[ordinal - 1] if ordinal is not None else None,
                    nonPerformanceReason=excluded.get(sid))
        if ordinal is not None and item["contour"] is None:
            raise ValueError(f"Missing extraction result for confirmed performance: {sid}")
    return {"status": "ready_partial" if missing else "ready", "missingExpected": missing,
            "adjudicated": review is not None}


def reviewed_bounds(boundaries, size, rate):
    result = []
    for start, end in boundaries:
        if not isfinite(start) or not isfinite(end) or not 0 <= start < end <= size / rate:
            raise ValueError("Boundary override lies outside the recording")
        bounds = (round(start * rate), round(end * rate))
        if bounds[0] >= bounds[1] or result and bounds[0] < result[-1][1]:
            raise ValueError("Boundary overrides must be ordered and nonoverlapping")
        result.append(bounds)
    return result


def segment_source(source_path, definition, categories, source_id, directory, review):
    wav_dir = directory / "wav"
    wav_dir.mkdir(parents=True, exist_ok=True)
    full_path = wav_dir / f"{source_id}.wav"
    convert_full_audio(source_path, full_path)
    audio, rate = sf.read(full_path, dtype="float32")
    bounds, energy, threshold, hop = segment_audio(audio, rate)
    np.savez_compressed(wav_dir / f"{source_id}-energy.npz", energy=energy, threshold=threshold, hop=hop)
    automatic = [(start / rate, end / rate) for start, end in bounds]
    if review and "boundariesSeconds" in review:
        bounds = reviewed_bounds(review["boundariesSeconds"], len(audio), rate)
    segments = []
    for index, (start, end) in enumerate(bounds, 1):
        sid = f"{source_id}-{index:03d}"
        item = {"segmentId": sid, "filename": definition["filename"], "detectedOrdinal": index,
                "tropeId": definition["trope"], "label": definition["label"], "partition": "independent-test",
                "startSeconds": start / rate, "endSeconds": end / rate, "durationSeconds": (end - start) / rate,
                "expectedOrdinal": None, "category": None, "nonPerformanceReason": None}
        try:
            item.update(prepare_segment(audio[start:end], rate, wav_dir / f"{sid}.wav"))
        except (OSError, ValueError, RuntimeError) as error:
            item.update(contour=None, flags=["pitch_extraction_failed"], exclusionReasons=[str(error)])
        segments.append(item)
    try:
        disposition = label_segments(segments, categories, review)
    except ValueError as error:
        disposition = {"status": "needs_review", "reviewError": str(error)}
    result = {**definition, **disposition, "sourceId": source_id, "sourceSha256": sha256(source_path),
              "pcmWavSha256": sha256(full_path), "durationSeconds": len(audio) / rate, "segments": segments,
              "detectedCount": len(segments), "automaticallyProposedBounds": automatic, "thresholdDbfs": threshold}
    if disposition["status"] == "needs_review":
        result["alternativeBoundariesForReview"] = []
        for gap, adjustment in ((.65, 3), (1, -3), (1.3, 3)):
            proposals, *_ = segment_audio(audio, rate, gap, adjustment)
            result["alternativeBoundariesForReview"].append({"minimumGap": gap, "thresholdAdjustmentDb": adjustment,
                                                            "boundsSeconds": [(a / rate, b / rate) for a, b in proposals]})
    return result


def inventory(directory, manifest):
    incoming = directory / "incoming"
    expected = [entry["filename"] for entry in manifest["recordings"]]
    missing = [filename for filename in expected if not (incoming / filename).is_file()]
    unexpected = sorted(path.name for path in incoming.iterdir()
                        if path.is_file() and path.suffix.lower() in {".m4a", ".wav", ".aac", ".mp3", ".ogg"}
                        and path.name not in expected)
    return {"expectedPerformances": manifest["expectedTotal"], "missingFiles": missing,
            "unlistedAudio": unexpected, "availableFiles": len(expected) - len(missing)}


def prepare(directory, frozen_path, output, review_path=None):
    frozen = load_frozen(frozen_path)
    manifest = read_json(directory / "manifest.json")
    validate_manifest(manifest, frozen["tropeIds"])
    if manifest != read_json(MANIFEST):
        raise ValueError("Independent input must follow the tracked recording protocol. Use review metadata for discrepancies.")
    availability = inventory(directory, manifest)
    result = {**availability, "manifest": manifest, "manifestSha256": sha256(MANIFEST),
              "frozenSha256": sha256(frozen_path), "sampleRate": SAMPLE_RATE,
              "sources": [], "status": "pending_recordings"}
    if not availability["missingFiles"] and not availability["unlistedAudio"]:
        source_dir = directory / "incoming"
        reviews = read_json(review_path) if review_path else {}
        names = [entry["filename"] for entry in manifest["recordings"]]
        if set(reviews) - set(names):
            raise ValueError("Review contains a filename absent from the manifest")
        hashes = [sha256(source_dir / name) for name in names]
        known = set(frozen["development"]["knownRecordingSha256"])
        if len(set(hashes)) != len(hashes) or known.intersection(hashes):
            raise ValueError("Independent dataset contains duplicate source audio or a development recording")
        for index, entry in enumerate(manifest["recordings"], 1):
            name = entry["filename"]
            try:
                processed = segment_source(source_dir / name, entry, manifest["categories"][entry["label"]],
                                           f"independent-{index:02d}", output, reviews.get(name))
            except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as error:
                processed = {**entry, "status": "processing_error", "error": str(error), "segments": []}
            result["sources"].append(processed)
            print(f"{name}: {processed['status']} ({len(processed['segments'])} detected)", flush=True)
        statuses = {source["status"] for source in result["sources"]}
        result["status"] = ("needs_review" if statuses - {"ready", "ready_partial"} else
                            "ready_partial" if "ready_partial" in statuses else "ready")
    elif availability["unlistedAudio"]:
        result["status"] = "manifest_discrepancy"
    write_json(output / "independent-segmentation.json", result)
    return result


def validated_performances(report, frozen_path):
    if report["status"] not in ("ready", "ready_partial") or report["frozenSha256"] != sha256(frozen_path):
        raise ValueError("Resolve independent segmentation and verify the frozen configuration before benchmarking")
    frozen = load_frozen(frozen_path)
    manifest = report["manifest"]
    validate_manifest(manifest, frozen["tropeIds"])
    if manifest != read_json(MANIFEST) or report["manifestSha256"] != sha256(MANIFEST):
        raise ValueError("Validation metadata does not match the independent recording protocol")
    if [entry["filename"] for entry in manifest["recordings"]] != [source["filename"] for source in report["sources"]]:
        raise ValueError("Independent sources do not match the declared inventory")
    hashes = [source["sourceSha256"] for source in report["sources"]]
    if len(hashes) != len(set(hashes)) or set(hashes).intersection(frozen["development"]["knownRecordingSha256"]):
        raise ValueError("Independent sources overlap development data or each other")
    items = []
    for source, definition in zip(report["sources"], manifest["recordings"], strict=True):
        if source["status"] not in ("ready", "ready_partial"):
            raise ValueError("Independent validation contains an unresolved source")
        categories = manifest["categories"][definition["label"]]
        ordinals = []
        for item in source["segments"]:
            if (item["partition"] != "independent-test" or item["label"] != definition["label"]
                    or item["tropeId"] != definition["trope"] or item["filename"] != definition["filename"]):
                raise ValueError("Independent segment does not match its declared source")
            if item["category"] is not None:
                ordinal = item["expectedOrdinal"]
                if (item["contour"] is None or type(ordinal) != int or not 1 <= ordinal <= len(categories)
                        or item["category"] != categories[ordinal - 1]):
                    raise ValueError("A confirmed take lacks its expected label or contour")
                ordinals.append(ordinal)
                items.append(item)
            elif not item["nonPerformanceReason"]:
                raise ValueError("A candidate lacks a verified disposition")
        missing = {int(key) for key in source["missingExpected"]}
        if ordinals != sorted(set(ordinals)) or missing.intersection(ordinals) or set(ordinals) | missing != set(range(1, len(categories) + 1)):
            raise ValueError("Independent source contains duplicate or unverified renditions")
    ids = {item["segmentId"] for item in items}
    if len(ids) != len(items) or not items or len(items) > report["expectedPerformances"]:
        raise ValueError("Invalid independent performance inventory")
    return items


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("init", "inventory", "prepare", "validate"))
    parser.add_argument("--directory", type=Path, default=INDEPENDENT)
    parser.add_argument("--output", type=Path, default=PHASE3 / "independent")
    parser.add_argument("--frozen", type=Path, default=PHASE3 / "frozen.json")
    parser.add_argument("--review", type=Path)
    args = parser.parse_args()
    if args.action == "init":
        initialize(args.directory)
        print(args.directory / "incoming")
    elif args.action == "inventory":
        print(inventory(args.directory, read_json(args.directory / "manifest.json")))
    elif args.action == "prepare":
        result = prepare(args.directory, args.frozen, args.output, args.review)
        print({key: result[key] for key in ("status", "availableFiles", "missingFiles", "unlistedAudio")})
        if result["status"] not in ("ready", "ready_partial"):
            raise SystemExit(2)
    else:
        report = read_json(args.output / "independent-segmentation.json")
        items = validated_performances(report, args.frozen)
        print({"status": report["status"], "verifiedPerformances": len(items), "expected": report["expectedPerformances"]})


if __name__ == "__main__":
    main()
