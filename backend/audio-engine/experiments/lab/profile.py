"""Measure local upload-to-response stages and equivalent shared comparisons."""

import argparse
import asyncio
from collections import defaultdict
from contextlib import ExitStack
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter_ns
from unittest.mock import patch

from imageio_ffmpeg import get_ffmpeg_exe

from experiments.dba.benchmark import stats
from experiments.dba.common import read_json, valid_segments, write_json
from experiments.phase3.freeze import frozen_references, load_frozen
from experiments.phase3.hybrid import compare, prepare_reference
from .common import FROZEN, LAB, PHASE1
from .compare import CONFIGS, comparison
from . import compare as shared
from .references import PreparedCache, contour_digest


async def request(app, method, path, body=b"", content_type=b"application/json", query=b""):
    """Use the real ASGI application without timing an external network or proxy."""
    messages = []
    sent = False

    async def receive():
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(event):
        messages.append(event)

    scope = {"type": "http", "http_version": "1.1", "asgi": {"version": "3.0", "spec_version": "2.4"},
             "method": method, "scheme": "http", "path": path, "raw_path": path.encode(), "root_path": "",
             "query_string": query, "headers": [(b"host", b"127.0.0.1"), (b"content-type", content_type),
                                                (b"content-length", str(len(body)).encode())],
             "client": ("127.0.0.1", 32100), "server": ("127.0.0.1", 8000)}
    await app(scope, receive, send)
    response = b"".join(event.get("body", b"") for event in messages if event["type"] == "http.response.body")
    return messages[0]["status"], response


def elapsed(start):
    return (perf_counter_ns() - start) / 1e6


def upload(app, audio, suffix):
    boundary = b"taamim-lab-audio-071164"
    body = (b"--" + boundary + b'\r\nContent-Disposition: form-data; name="file"; filename="attempt.' + suffix.encode()
            + b'"\r\nContent-Type: application/octet-stream\r\n\r\n' + audio + b"\r\n--" + boundary + b"--\r\n")
    status, response = asyncio.run(request(app, "POST", "/api/v1/extract-pitch", body, b"multipart/form-data; boundary=" + boundary))
    if status != 200:
        raise ValueError(f"Production upload returned {status}: {response[:300]!r}")
    return json.loads(response)


def measure_pipeline(path, reference):
    import main
    from dsp import dtw_matcher, pitch_extractor
    from starlette.requests import Request
    from starlette.responses import JSONResponse

    stages = defaultdict(float)

    def hook(scope, obj, key, stage):
        previous = getattr(obj, key)

        def wrapper(*args, **kwargs):
            start = perf_counter_ns()
            try:
                return previous(*args, **kwargs)
            finally:
                stages[stage] += elapsed(start)

        scope.enter_context(patch.object(obj, key, wrapper))

    original_form = Request._get_form

    async def form(self, *args, **kwargs):
        start = perf_counter_ns()
        try:
            return await original_form(self, *args, **kwargs)
        finally:
            stages["multipartParse"] += elapsed(start)

    audio = path.read_bytes()
    instrument_start = perf_counter_ns()
    with ExitStack() as tracer:
        tracer.enter_context(patch.object(Request, "_get_form", form))
        for obj, key, stage in (
            (main.shutil, "copyfileobj", "temporaryUploadWrite"),
            (pitch_extractor, "_load_audio", "decodeAndLoad"),
            (pitch_extractor.subprocess, "run", "ffmpegProcess"),
            (pitch_extractor.librosa.effects, "trim", "silenceTrim"),
            (pitch_extractor.librosa, "pyin", "pyin"),
            (pitch_extractor, "compute_median_tonic", "tonic"),
            (pitch_extractor, "normalize_to_semitones", "extractNormalize"),
            (dtw_matcher, "normalize_pitch_points", "matcherNormalize"),
            (dtw_matcher, "smooth_semitone_contour", "matcherSmooth"),
            (dtw_matcher, "fastdtw", "fastDtw"),
            (main, "match_pitch_contours", "matcherTotal"),
            (JSONResponse, "render", "responseSerialize"),
        ):
            hook(tracer, obj, key, stage)
        instrument_ms = elapsed(instrument_start)
        start = perf_counter_ns()
        contour = upload(main.app, audio, path.suffix.lstrip("."))
        stages["uploadRoundTrip"] = elapsed(start)
        start = perf_counter_ns()
        body = json.dumps({"userContour": contour, "referenceContour": reference.points, "referenceTonicF0": reference.tonic}).encode()
        stages["scoreRequestSerialize"] = elapsed(start)
        start = perf_counter_ns()
        status, response = asyncio.run(request(main.app, "POST", "/api/v1/score-attempt", body))
        stages["scoreRoundTrip"] = elapsed(start)
        if status != 200:
            raise ValueError(f"Production scoring returned {status}: {response[:300]!r}")
    stages["combinedRoundTrip"] = stages["uploadRoundTrip"] + stages["scoreRoundTrip"] + stages["scoreRequestSerialize"]
    stages["scoreAndBookkeeping"] = stages["matcherTotal"] - sum(stages[k] for k in ("matcherNormalize", "matcherSmooth", "fastDtw"))
    stages["instrumentSetup"] = instrument_ms
    return {"milliseconds": dict(stages), "score": json.loads(response), "voicedFrames": sum(p["isVoiced"] for p in contour["points"])}


def measure_batch(attempts, refs, configs):
    cache = PreparedCache()
    results = []
    for index, attempt in enumerate(attempts):
        contour, trope = attempt["contour"], attempt["tropeId"]
        targets = {method: group[trope] for method, group in refs.items()}
        digests = {method: contour_digest(ref) for method, ref in targets.items()}
        prep_start = perf_counter_ns()
        for method, ref in targets.items():
            cache.get(ref, digests[method])
        row = {"segmentId": attempt["segmentId"], "cachedReferenceLoadMs": elapsed(prep_start)}
        values = {}
        for implementation in (("before", "after") if index % 2 == 0 else ("after", "before")):
            start = perf_counter_ns()
            if implementation == "before":
                scores = {}
                for name, config in configs.items():
                    reference = targets[config["referenceMethod"]]
                    scores[name] = compare(contour, reference, prepare_reference(reference), config)
            else:
                parts = defaultdict(float)
                def measure(name, previous):
                    def wrapped(*args, **kwargs):
                        step = perf_counter_ns()
                        result = previous(*args, **kwargs)
                        parts[name] += elapsed(step)
                        return result
                    return wrapped
                with patch.object(shared, "collect_features", measure("afterFeaturesMs", shared.collect_features)), \
                     patch.object(shared, "details", measure("afterScoreDetailsMs", shared.details)):
                    scores, observed = comparison(contour, targets, configs, cache, digests)
                row.update(parts)
                row["afterFastDtwCalls"] = sum(value[0].calls for value in observed.values())
                scores = {key: value["score"] for key, value in scores.items()}
            row[implementation + "Ms"] = elapsed(start)
            values[implementation] = scores
        if values["before"] != values["after"]:
            raise ValueError(f"Cached comparison changed scores for {attempt['segmentId']}: {values}")
        results.append(row)
    return results


def native_distance_probe(attempts, refs):
    """Do not enable the faster scalar norm: this probe checks path and distance identity."""
    from dsp import dtw_matcher
    rows = []
    previous = dtw_matcher.fastdtw
    for attempt in attempts:
        ref = refs["single"][attempt["tropeId"]]
        contour = attempt["contour"]
        original = dtw_matcher.match_pitch_contours(contour["points"], ref.points, contour["tonicF0Hz"], ref.tonic)
        paths = []
        classic_ms = native_ms = 0.0
        def probe(user, guide, *, dist):
            nonlocal classic_ms, native_ms
            start = perf_counter_ns()
            a = previous(user, guide, dist=dist)
            classic_ms += elapsed(start)
            start = perf_counter_ns()
            b = previous(user, guide, dist=1)
            native_ms += elapsed(start)
            paths.append((a[1] == b[1], abs(a[0] - b[0])))
            return b
        with patch.object(dtw_matcher, "fastdtw", probe):
            faster = dtw_matcher.match_pitch_contours(contour["points"], ref.points, contour["tonicF0Hz"], ref.tonic)
        rows.append({"segmentId": attempt["segmentId"], "pathComparisons": len(paths),
                     "differentPaths": sum(not equal for equal, _ in paths), "largestCostDelta": max((delta for _, delta in paths), default=0),
                     "sameResult": original == faster, "classicDtwMs": classic_ms, "nativeDtwMs": native_ms})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--child", type=Path)
    parser.add_argument("--trope")
    parser.add_argument("--cold", type=int, default=3)
    parser.add_argument("--warm", type=int, default=8)
    parser.add_argument("--native-only", action="store_true")
    parser.add_argument("--batch-only", action="store_true")
    parser.add_argument("--pipeline-only", action="store_true")
    args = parser.parse_args()
    frozen = load_frozen(FROZEN)
    refs = frozen_references(frozen)
    if args.child:
        print(json.dumps(measure_pipeline(args.child, refs["single"][args.trope])))
        return
    report = read_json(PHASE1 / "segmentation.json")
    attempts = valid_segments(report, "test")
    config = {key: frozen["configurations"][key] for key in CONFIGS}
    batch_keys = ("beforeMs", "afterMs", "afterFeaturesMs", "afterScoreDetailsMs", "cachedReferenceLoadMs")
    if args.batch_only:
        batch = measure_batch(attempts, refs, config)
        write_json(LAB / "batch-final.json", {"rows": batch, **{key: stats([row[key] for row in batch]) for key in batch_keys}})
        print(f"Profiled {len(batch)} equivalent batches", flush=True)
        return
    if args.native_only:
        outcomes = native_distance_probe(attempts, refs)
        write_json(LAB / "native-distance.json", {"rows": outcomes, **{k: stats([row[k] for row in outcomes])
                                                                    for k in ("classicDtwMs", "nativeDtwMs")}})
        print(f"Compared native scalar distance on {len(outcomes)} performances", flush=True)
        return
    example = sorted(attempts, key=lambda e: e["durationSeconds"])[len(attempts) // 2]
    source = PHASE1 / "wav" / f"{example['segmentId']}.wav"
    ref = refs["single"][example["tropeId"]]
    with TemporaryDirectory(prefix="taamim-lab-profile-") as temp:
        m4a = Path(temp) / "attempt.m4a"
        subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(source), "-c:a", "aac", str(m4a)], check=True)
        cold = []
        for _ in range(args.cold):
            start = perf_counter_ns()
            child = subprocess.run([sys.executable, "-m", __spec__.name, "--child", str(m4a), "--trope", example["tropeId"]],
                                   check=True, capture_output=True, text=True, timeout=120)
            result = json.loads(child.stdout)
            result["milliseconds"]["freshProcessWall"] = elapsed(start)
            cold.append(result)
        measure_pipeline(m4a, ref)
        warm = [measure_pipeline(m4a, ref) for _ in range(args.warm)]
        wav = [measure_pipeline(source, ref) for _ in range(args.warm)]
    def profile(group):
        keys = {key for item in group for key in item["milliseconds"]}
        return {key: stats([item["milliseconds"].get(key, 0) for item in group]) for key in sorted(keys)}
    pipeline = {"fixtureSegment": example["segmentId"], "fixtureDurationSeconds": example["durationSeconds"],
                "coldM4a": profile(cold), "warmM4a": profile(warm), "warmWav": profile(wav),
                "rawPipeline": {"coldM4a": cold, "warmM4a": warm, "warmWav": wav}}
    if args.pipeline_only:
        write_json(LAB / "pipeline-final.json", pipeline)
        print("Profiled cold and warm ASGI requests", flush=True)
        return
    batch = measure_batch(attempts, refs, config)
    native = native_distance_probe(attempts, refs)
    write_json(LAB / "profile.json", {**pipeline, "batch": {"rows": batch, **{key: stats([row[key] for row in batch]) for key in batch_keys}},
                                    "nativeDistanceProbe": native})
    print(f"Profiled {len(batch)} equivalent batches", flush=True)


if __name__ == "__main__":
    main()
