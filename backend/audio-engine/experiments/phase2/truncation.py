"""Create controlled incomplete audio from the validated cuts and re-extract pYIN."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import librosa
import numpy as np
import soundfile as sf

from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.common import OUTPUT, read_json, sha256, valid_segments, validate_partitions, write_json


PHASE1 = OUTPUT / "owner-split"
PHASE2 = OUTPUT / "phase2"
CUTS = {
    "prefix25": ((0.0, 0.25),),
    "prefix50": ((0.0, 0.50),),
    "prefix75": ((0.0, 0.75),),
    "missing_start25": ((0.25, 1.0),),
    "missing_end15": ((0.0, 0.85),),
    "missing_middle25": ((0.0, 0.375), (0.625, 1.0)),
}


def retain_audio(audio, sample_rate, ranges):
    clips = [audio[round(start * len(audio)):round(end * len(audio))] for start, end in ranges]
    if len(clips) == 1:
        return clips[0]
    left, right = clips
    overlap = min(round(0.015 * sample_rate), len(left), len(right))
    if overlap == 0:
        return np.concatenate((left, right))
    crossfade = np.linspace(0, 1, overlap)
    return np.concatenate((left[:-overlap], left[-overlap:] * (1 - crossfade) + right[:overlap] * crossfade,
                           right[overlap:]))


def reextract(segment, *, wav_dir):
    path = wav_dir / f"{segment['segmentId']}.wav"
    audio, rate = sf.read(path, dtype="float32")
    trimmed, span = librosa.effects.trim(audio, top_db=30)
    examples = []
    with TemporaryDirectory(prefix="taamim-phase2-") as temp:
        for variant, ranges in CUTS.items():
            cropped = retain_audio(trimmed, rate, ranges)
            target = Path(temp) / f"{variant}.wav"
            sf.write(target, cropped, rate, subtype="PCM_16")
            contour = extract_pitch_contour(str(target))
            examples.append({
                "segmentId": segment["segmentId"], "tropeId": segment["tropeId"],
                "partition": segment["partition"], "variant": variant, "ranges": ranges,
                "trimmedSpanSamples": span.tolist(), "retainedSamples": len(cropped),
                "contour": contour,
                "voicedFrames": sum(point["isVoiced"] for point in contour["points"]),
            })
    return examples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PHASE1)
    parser.add_argument("--output", type=Path, default=PHASE2)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    segmentation = args.input / "segmentation.json"
    report = read_json(segmentation)
    validate_partitions(report)
    originals = valid_segments(report, "train") + valid_segments(report, "test")
    run = partial(reextract, wav_dir=args.input / "wav")
    variants = []
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        for index, records in enumerate(executor.map(run, originals), 1):
            variants.extend(records)
            if index % 10 == 0 or index == len(originals):
                print(f"Re-extracted incomplete audio: {index}/{len(originals)} originals", flush=True)
    write_json(args.output / "truncations.json", {"segmentationSha256": sha256(segmentation), "examples": variants})


if __name__ == "__main__":
    main()
