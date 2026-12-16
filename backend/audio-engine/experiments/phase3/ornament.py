"""Probe abbreviated ornaments versus comparable whole-phrase tempo changes on old audio."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import librosa
import numpy as np
from scipy.signal import find_peaks
import soundfile as sf

from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.common import read_json, sha256, valid_segments, write_json
from experiments.phase2.truncation import PHASE1, retain_audio
from .collect import PHASE3
from .freeze import frozen_references, load_frozen
from .hybrid import apply_config, collect_features, prepare_reference
from experiments.phase2.features import observe_match


def prominent_turn(semitones):
    values = np.asarray(semitones)
    candidates = []
    for signal in (values, -values):
        frames, details = find_peaks(signal, prominence=.65, distance=max(2, round(.10 * len(signal))))
        candidates.extend((float(p), int(index)) for index, p in zip(frames, details["prominences"])
                          if .18 <= index / max(1, len(signal) - 1) <= .82)
    return max(candidates, default=(0, None))[1]


def probe(sample, *, source_dir, references, configs):
    sid, trope = sample["segmentId"], sample["tropeId"]
    points = [p for p in sample["contour"]["points"] if p["isVoiced"]]
    turn = prominent_turn([p["semitoneRel"] for p in points])
    if turn is None:
        return {"segmentId": sid, "tropeId": trope, "status": "no_prominent_internal_turn"}
    raw, sr = sf.read(source_dir / f"{sid}.wav", dtype="float32")
    audio, _ = librosa.effects.trim(raw, top_db=30)
    _, voiced, probability = librosa.pyin(audio, fmin=65, fmax=600, sr=sr, hop_length=512, fill_na=0)
    voiced_ix = np.flatnonzero(voiced & (probability >= .25))
    if not len(voiced_ix):
        return {"segmentId": sid, "tropeId": trope, "status": "no_voiced_anchor_after_extraction"}
    center = (int(voiced_ix[0]) * 512 / sr + points[turn]["timestampMs"] / 1000) * sr / len(audio)
    width = min(.075, .20 * sr / len(audio))
    start, end = center - width / 2, center + width / 2
    if not .05 < start < end < .95:
        return {"segmentId": sid, "tropeId": trope, "status": "turn_too_close_to_waveform_boundary"}
    local = retain_audio(audio, sr, ((0, start), (end, 1)))
    faster = librosa.effects.time_stretch(audio, rate=len(audio) / len(local))
    ref = references[trope]
    prepared = prepare_reference(ref)
    values = {}
    with TemporaryDirectory(prefix="taamim-ornament-probe-") as temp:
        for name, source in (("shortened_turn", local), ("uniformly_faster", faster)):
            path = Path(temp) / f"{name}.wav"
            sf.write(path, source, sr, subtype="PCM_16")
            performance = extract_pitch_contour(str(path))
            observed = observe_match(performance, ref)
            features = collect_features(observed, prepared)
            values[name] = {"retainedFraction": len(source) / len(audio), "scores": {}}
            for name_cfg, conf in configs.items():
                score = apply_config(observed.score["accuracyScore"], features, conf)
                values[name]["scores"][name_cfg] = {"score": score, "passed": score >= conf["threshold"]}
    return {"segmentId": sid, "tropeId": trope, "status": "evaluated", "removedIntervalFraction": [start, end],
            "variants": values}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE3)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    frozen = load_frozen(args.output / "frozen.json")
    segmentation = args.input / "segmentation.json"
    if frozen["development"]["segmentationSha256"] != sha256(segmentation):
        raise ValueError("Waveform probe requires the matching development segmentation")
    report = read_json(segmentation)
    configs = {key: frozen["configurations"][key] for key in ("A", "I", "Hybrid")}
    worker = partial(probe, source_dir=args.input / "wav", references=frozen_references(frozen)["single"], configs=configs)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        rows = list(pool.map(worker, valid_segments(report, "test")))
    included = [row for row in rows if row["status"] == "evaluated"]
    summary = {configuration: {variant: sum(row["variants"][variant]["scores"][configuration]["passed"] for row in included)
                               for variant in ("shortened_turn", "uniformly_faster")} for configuration in configs}
    write_json(args.output / "ornament-probe.json", {"rows": rows, "evaluated": len(included), "summary": summary})
    print(f"Evaluated {len(included)}/{len(rows)} ornament pairs", summary, flush=True)


if __name__ == "__main__":
    main()
