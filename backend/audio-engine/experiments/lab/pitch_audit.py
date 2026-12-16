"""Measure independent pitch refinements on known signals and existing recorded attempts."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial

import numpy as np
import soundfile as sf

from experiments.dba.common import read_json, valid_segments, write_json
from .common import LAB, PHASE1
from .pitch import HOP, MODES, summarize, track_audio


def record_case(segment, directory):
    audio, rate = sf.read(directory / f"{segment['segmentId']}.wav", dtype="float32")
    track = track_audio(audio, rate)
    results = {}
    for mode in MODES:
        result = summarize(track, mode)
        c = result["contour"]
        results[mode] = {"voicedFrames": result["voicedFrames"], "tonicHz": c["tonicF0Hz"],
                         "repairCounts": {key: len(set(frames)) for key, frames in result["repairs"].items()}}
        if mode == "production" and c != segment["contour"]:
            raise ValueError(f"Instrumented pYIN disagrees with the stored production extract: {segment['segmentId']}")
    return {"segmentId": segment["segmentId"], "tropeId": segment["tropeId"], "flags": segment["flags"], "modes": results}


def controlled_cases(rate=22050):
    time = np.arange(2 * rate) / rate
    rng = np.random.default_rng(20261216)
    ones = np.ones(len(time))
    for label, pitch, envelope, noise in (
        ("steady", 190 * ones, .27 * ones, .0),
        ("vibrato", 190 * 2 ** (.55 * np.sin(2 * np.pi * 5 * time) / 12), .25 * ones, .015),
        ("short_ornament", 190 * 2 ** (2.8 * np.exp(-((time - .90) / .045) ** 2) / 12), .23 * ones, .015),
        ("rapid_transition", np.where(time < 1, 188, 254), .25 * ones, .02),
        ("true_short_octave", np.where((time > .94) & (time < 1.08), 380, 190), .25 * ones, .0),
        ("quiet_vowels_under_noise", 180 * ones, np.where((time > .78) & (time < 1.15), .07, .20), .042),
        ("internal_pause", 205 * ones, .25 * ((time < .85) | (time > 1.16)), .012),
        ("strong_second_harmonic", 168 * ones, .22 * ones, .012),
        ("noise_only", 220 * ones, np.zeros(len(time)), .035),
    ):
        phase = 2 * np.pi * np.cumsum(pitch) / rate
        wave = envelope * (np.sin(phase) + .26 * np.sin(2 * phase) + .11 * np.sin(3 * phase))
        if label == "strong_second_harmonic":
            wave = envelope * (.24 * np.sin(phase) + .9 * np.sin(2 * phase) + .15 * np.sin(3 * phase))
        wave = wave + rng.normal(0, noise, len(wave))
        yield label, wave.astype(np.float32), pitch, envelope > 0


def synthetic_audit():
    output = []
    for label, audio, pitch, voiced in controlled_cases():
        track = track_audio(audio, 22050)
        centers = np.minimum(len(audio) - 1, track.offset + np.arange(len(track.f0)) * HOP)
        truth = voiced[centers]
        rows = {}
        for mode in MODES:
            result = summarize(track, mode)
            selected = np.zeros(len(centers), dtype=bool)
            f0 = np.zeros(len(centers))
            start = result["frameOffset"]
            points = result["contour"]["points"]
            selected[start:start + len(points)] = [p["isVoiced"] for p in points]
            f0[start:start + len(points)] = [p["f0Hz"] for p in points]
            true = selected & truth
            error = np.abs(12 * np.log2(f0[true] / pitch[centers[true]]))
            rows[mode] = {"truthVoicedFrames": int(truth.sum()), "missedVoicedFrames": int((truth & ~selected).sum()),
                          "falseVoicedFrames": int((selected & ~truth).sum()),
                          "octaveErrors": int(((error >= 11) & (error <= 13)).sum()), "withinHalfSemitone": int((error <= .5).sum()),
                          "medianAbsSemitoneError": float(np.median(error)) if len(error) else None,
                          "repairs": {key: len(set(frames)) for key, frames in result["repairs"].items()}}
        output.append({"case": label, "modes": rows})
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    report = read_json(PHASE1 / "segmentation.json")
    attempts = valid_segments(report, "test")
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        real = list(pool.map(partial(record_case, directory=PHASE1 / "wav"), attempts))
    write_json(LAB / "pitch-audit.json", {"productionContoursReproduced": len(real), "recordings": real,
                                         "controlled": synthetic_audit()})
    print(f"Verified {len(real)} production pitch contours and evaluated nine controlled audio signals", flush=True)


if __name__ == "__main__":
    main()
