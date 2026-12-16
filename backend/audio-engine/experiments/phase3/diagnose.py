"""Explain one attempt or the six phase 2 rejections and save annotated plots."""

import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import soundfile as sf

from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.common import read_json, valid_segments, write_json
from experiments.phase2.features import observe_match, path_geometry, reference_coverage, span
from experiments.phase2.truncation import PHASE1, PHASE2
from .collect import PHASE3
from .freeze import frozen_references, load_frozen
from .hybrid import collect_features, hybrid_score, prepare_reference, spec
from .ingest import validated_performances


def decision_details(original, values, config):
    settings = spec(config["weights"]) if config["kind"] == "legacy" else config["settings"]
    result = hybrid_score(original, values, settings, explain=True)
    if config["kind"] == "legacy":
        result["score"] = round(max(0, original - sum(result["penalties"].values())), 1)
    result.update(threshold=config["threshold"], passed=result["score"] >= config["threshold"])
    return result


def explain(sample, target, config_name, frozen, wav_path, out):
    config = frozen["configurations"][config_name]
    ref = frozen_references(frozen)[config["referenceMethod"]][target]
    shape = prepare_reference(ref)
    observation = observe_match(sample["contour"], ref)
    alignment = observation.alignment
    base = observation.score["accuracyScore"]
    features, support = collect_features(observation, shape, include_support=True)
    result = {"segmentId": sample["segmentId"], "targetTropeId": target, "configuration": config_name,
              "referenceId": ref.id, "production": observation.score, "features": features,
              "experimental": decision_details(base, features, config), "fastDtwCalls": observation.calls,
              "segmentation": {key: sample.get(key) for key in ("filename", "sourceFile", "startSeconds", "endSeconds",
                                                                  "durationSeconds", "flags", "voicedFrameCount",
                                                                  "voicedFrameDensity", "medianVoicedConfidence")},
              "tonicHz": sample["contour"]["tonicF0Hz"], "alignment": None}
    if alignment is not None:
        ui, ri = alignment.path.T
        user, reference = alignment.user, alignment.reference
        lag, excess = path_geometry(alignment.path, len(user), len(reference))
        up = ui / max(1, len(user) - 1)
        rp = ri / max(1, len(reference) - 1)
        errors = np.abs(user[ui] - reference[ri])
        geometry_outliers = np.abs(up - rp) > .20
        pitch_outliers = errors > 1.0
        joint = geometry_outliers & pitch_outliers
        coverage, weakest = reference_coverage(alignment)
        result["alignment"] = {
            "shiftSemitones": alignment.shift, "lagP90": lag, "excessPath": excess,
            "referenceCoverage": coverage, "worstQuarterCoverage": weakest,
            "userRobustRange": float(span(user)), "referenceRobustRange": float(span(reference)),
            "userOpeningEnding": [float(np.median(chunk)) for chunk in (user[:max(1, len(user)//8)], user[-max(1, len(user)//8):])],
            "referenceOpeningEnding": [float(np.median(chunk)) for chunk in (reference[:max(1, len(reference)//8)], reference[-max(1, len(reference)//8):])],
            "highLagPathShare": float(geometry_outliers.mean()), "pitchErrorShare": float(pitch_outliers.mean()),
            "overlapShareOfPitchErrors": float(joint.sum() / max(1, pitch_outliers.sum())),
            "pivotShareOfOverlaps": [float(np.sum(joint & (rp >= a) & (rp <= b)) / max(1, joint.sum()))
                                    for a, b in ((0, 1/3), (1/3, 2/3), (2/3, 1))],
            "userContour": user.tolist(), "referenceContour": reference.tolist(), "path": alignment.path.tolist(),
            "transitionSupport": support.tolist(),
        }
    if result["experimental"]["penalties"]:
        terms = result["experimental"]["penalties"]
        result["largestPenalty"] = max(terms, key=terms.get)
        result["withoutPenalty"] = {}
        for key in terms:
            if config["kind"] == "legacy":
                reduced = dict(config, weights={name: weight for name, weight in config["weights"].items() if name != key})
            else:
                settings = config["settings"]
                reduced = dict(config, settings=dict(settings, weights={name: weight for name, weight in settings["weights"].items()
                                                                       if name != key}))
            counterfactual = decision_details(base, features, reduced)
            result["withoutPenalty"][key] = {"score": counterfactual["score"], "passed": counterfactual["passed"]}
    name = f"{sample['segmentId']}--{target.removeprefix('seed-taam-')}--{config_name}"
    out.mkdir(parents=True, exist_ok=True)
    write_json(out / f"{name}.json", result)
    diagnostic_plot(result, sample, wav_path, out / f"{name}.png")
    return result


def diagnostic_plot(result, sample, wav_path, target):
    figure, axes = plt.subplots(2, 3, figsize=(16, 8), constrained_layout=True)
    wave, raw, pitch, path, coverage, penalties = axes.flat
    if wav_path and wav_path.is_file():
        audio, rate = sf.read(wav_path, dtype="float32")
        wave.plot(np.arange(len(audio)) / rate, audio, color="#4C566A", linewidth=.65)
    wave.set(xlabel="Segment time (s)", ylabel="Amplitude", title="Segment waveform")
    points = sample["contour"]["points"]
    raw.plot([point["timestampMs"] / 1000 for point in points],
             [point["f0Hz"] if point["isVoiced"] else np.nan for point in points], color="#009E73")
    raw.set(xlabel="Contour time (s)", ylabel="Hz", title="pYIN voiced pitch")
    info = result["alignment"]
    if info:
        user = info["userContour"]
        ref = info["referenceContour"]
        ui, ri = np.asarray(info["path"]).T
        x = np.linspace(0, 1, len(ref))
        pitch.plot(np.linspace(0, 1, len(user)), user, color="#D55E00", label="Attempt with tonic shift")
        pitch.plot(x, ref, color="#0072B2", label="Reference")
        pitch.legend(fontsize=8)
        path.plot([0, 1], [0, 1], color="#555555", linestyle=":")
        path.plot(ri / max(1, len(ref) - 1), ui / max(1, len(user) - 1), color="#0072B2")
        path.set(xlim=(0, 1), ylim=(0, 1))
        coverage.plot(x, info["transitionSupport"], color="#009E73")
        for marker in (1/3, 2/3):
            coverage.axvline(marker, linestyle=":", color="#555555")
    pitch.set(xlabel="Voiced progress", ylabel="Relative semitones", title="Pitch patterns")
    path.set(xlabel="Reference progress", ylabel="Attempt progress", title="Winning DTW alignment")
    coverage.set(xlabel="Reference progress", ylabel="Support", title="Support for reference changes", ylim=(0, 1.05))
    details = result["experimental"]
    terms = dict(details["penalties"])
    if details["guardPenalty"]:
        terms["incomplete guard"] = details["guardPenalty"]
    penalties.barh(list(terms), list(terms.values()), color="#D55E00")
    penalties.set(xlabel="Score points deducted", title=f"Experimental score {details['score']:.1f} · threshold {details['threshold']:g}")
    figure.suptitle(f"{result['segmentId']} · {result['targetTropeId'].removeprefix('seed-taam-')} · "
                    f"Production score {result['production']['accuracyScore']:.1f} · Timing {result['production']['timingAccuracy']:.1f}")
    figure.savefig(target, dpi=150)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frozen", type=Path, default=PHASE3 / "frozen.json")
    parser.add_argument("--source", choices=("exploratory", "independent"), default="exploratory")
    parser.add_argument("--independent", type=Path, default=PHASE3 / "independent")
    parser.add_argument("--output", type=Path, default=PHASE3 / "diagnostics")
    parser.add_argument("--segment-id")
    parser.add_argument("--target")
    parser.add_argument("--configuration", default="I")
    parser.add_argument("--variant", help="Phase 2 controlled cut name for an exploratory recording")
    parser.add_argument("--phase2-false-rejections", action="store_true")
    parser.add_argument("--probe-pyin-confidence", action="store_true", help="Also inspect the waveform at pYIN confidence 0.05")
    args = parser.parse_args()
    frozen = load_frozen(args.frozen)
    if args.source == "independent":
        if args.phase2_false_rejections or args.variant:
            parser.error("Phase 2 rejections and waveform cuts use the exploratory recordings")
        report = read_json(args.independent / "independent-segmentation.json")
        samples = validated_performances(report, args.frozen)
        wav_dir = args.independent / "wav"
    else:
        seg = read_json(PHASE1 / "segmentation.json")
        samples = valid_segments(seg, "test")
        wav_dir = PHASE1 / "wav"
    lookup = {item["segmentId"]: item for item in samples}
    if args.variant and args.probe_pyin_confidence:
        parser.error("The pYIN probe requires the original segment WAV")

    def run(item, trope, configuration, wav):
        evidence = explain(item, trope, configuration, frozen, wav, args.output)
        if args.probe_pyin_confidence:
            original_id = item["segmentId"]
            recovered = extract_pitch_contour(str(wav), min_voiced_probability=.05)
            probe = explain({**item, "segmentId": f"{original_id}-pyin-probe", "contour": recovered},
                            trope, configuration, frozen, wav, args.output)
            evidence["pyinSensitivity"] = {"voicedFrames": sum(point["isVoiced"] for point in recovered["points"]),
                                           "productionScore": probe["production"]["accuracyScore"],
                                           "experimentalScore": probe["experimental"]["score"]}
        return evidence

    if args.phase2_false_rejections:
        phase2 = read_json(PHASE2 / "results.json")["exploratory"]["I"]
        misses = [(row["segmentId"], row["targetTropeId"]) for row in phase2["scoreRows"]
                  if row["actualTropeId"] == row["targetTropeId"] and not row["passed"]]
        evidence = [run(lookup[sid], trope, "I", wav_dir / f"{sid}.wav") for sid, trope in misses]
        write_json(args.output / "phase2-false-rejections.json", evidence)
        print(f"Explained {len(evidence)} phase 2 false rejections", flush=True)
    else:
        if args.segment_id not in lookup:
            parser.error("Provide a valid --segment-id for the selected source")
        sample = lookup[args.segment_id]
        wav = wav_dir / f"{args.segment_id}.wav"
        if args.variant:
            truncated = read_json(PHASE2 / "truncations.json")["examples"]
            variant = next((row for row in truncated if row["segmentId"] == args.segment_id and row["variant"] == args.variant), None)
            if variant is None:
                parser.error("Unknown waveform cut for the selected segment")
            sample = {**sample, "contour": variant["contour"], "segmentId": f"{args.segment_id}-{args.variant}"}
            wav = None
        details = run(sample, args.target or sample["tropeId"], args.configuration, wav)
        print({"productionScore": details["production"]["accuracyScore"], **details["experimental"]}, flush=True)


if __name__ == "__main__":
    main()
