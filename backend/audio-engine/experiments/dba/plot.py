"""Plot private waveform boundaries, pitch reviews, template overlays, and classification."""

import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from .benchmark import references_for_trope
from .common import OUTPUT, read_json, sha256, valid_segments


COLORS = {"train": "#0072B2", "validation": "#E69F00", "test": "#009E73", "excluded": "#D55E00"}


def plot_boundaries(report, output, plots):
    sources = report["sources"]
    figure, axes = plt.subplots(len(sources), 1, figsize=(15, 2 * len(sources)), squeeze=False,
                                constrained_layout=True)
    for source, (axis,) in zip(sources, axes):
        if source["status"] != "segmented":
            axis.set_title(f"{source['sourceId']}: {source['status']}")
            continue
        energy_path = output / "wav" / f"{source['sourceId']}-energy.npz"
        with np.load(energy_path) as data:
            time = np.arange(len(data["energy"])) * float(data["hop"]) / report["sampleRate"]
            axis.plot(time, np.maximum(-85, data["energy"]), linewidth=0.65, color="#394558")
            axis.axhline(float(data["threshold"]), color="black", linestyle=":", linewidth=0.65)
        for ordinal, segment in enumerate(source["segments"], 1):
            start, end = segment["startSeconds"], segment["endSeconds"]
            category = "excluded" if segment["exclusionReasons"] else segment["partition"]
            axis.axvspan(start, end, color=COLORS[category], alpha=0.16)
            axis.text((start + end) / 2, -16, str(ordinal), ha="center", fontsize=7, color=COLORS[category])
        axis.set(xlim=(0, source["durationSeconds"]), ylim=(-85, 0), ylabel="dBFS",
                 title=f"{source['sourceId']} · {source['tropeId'].removeprefix('seed-taam-')}")
    axes[-1, 0].set_xlabel("Time in full source (s)")
    figure.savefig(plots / "segmentation-overview.png", dpi=150)
    plt.close(figure)


def plot_pitch_reviews(report, plots):
    for source in report["sources"]:
        segments = source["segments"]
        if not segments:
            continue
        columns = 4
        figure, axes = plt.subplots((len(segments) + columns - 1) // columns, columns,
                                    figsize=(14, 2.5 * ((len(segments) + columns - 1) // columns)),
                                    constrained_layout=True)
        for axis, segment in zip(axes.flat, segments):
            contour = segment["contour"]
            flagged = segment["flags"] + segment["exclusionReasons"]
            category = "excluded" if segment["exclusionReasons"] else segment["partition"]
            if contour:
                axis.plot([point["timestampMs"] / 1000 for point in contour["points"]],
                          [point["semitoneRel"] if point["isVoiced"] else np.nan for point in contour["points"]],
                          color=COLORS[category], linewidth=1.4)
            label = f"{segment['segmentId']} · {segment['startSeconds']:.2f} s"
            axis.set_title(label if not flagged else f"{label}\n{flagged[0]}", fontsize=8)
            axis.set(xlabel="Time (s)", ylabel="Relative semitones")
            axis.grid(alpha=0.15)
        for axis in list(axes.flat)[len(segments):]:
            axis.axis("off")
        figure.savefig(plots / f"pitch-{source['sourceId']}.png", dpi=150)
        plt.close(figure)


def plot_template_overlays(report, bundle, production, plots):
    train = valid_segments(report, "train")
    for trope in report["manifest"]["tropeIds"].values():
        refs = references_for_trope(trope, train, bundle, production)
        figure, axes = plt.subplots(1, 2, figsize=(13, 4), constrained_layout=True)
        for axis, relative in zip(axes, (False, True)):
            baseline = "Production reference" if trope in production else "Training medoid baseline"
            for key, line, color, width, alpha, label in (
                ("multiple", "-", "#657892", 1, .28, "Training renditions"),
                ("single", "--", "#D55E00", 1.6, 1, baseline),
                ("dba", "-", "#0072B2", 2.3, 1, "DBA"),
            ):
                for index, reference in enumerate(refs[key]):
                    points = reference.points
                    if all("timestampMs" in point for point in points) and points[-1]["timestampMs"] > points[0]["timestampMs"]:
                        times = (np.array([p["timestampMs"] for p in points]) - points[0]["timestampMs"]) / 1000
                    else:
                        times = np.arange(len(points)) * report["hopLength"] / report["sampleRate"]
                    axis.plot(times / times[-1] if relative else times,
                              [p["semitoneRel"] if p.get("isVoiced", True) else np.nan for p in points],
                              line, color=color, linewidth=width, alpha=alpha, label=label if index == 0 else None)
            axis.set(xlabel="Fraction of contour span" if relative else "Time (s)", ylabel="Relative semitones")
            axis.axhline(0, color="#999999", linewidth=.6)
            axis.grid(alpha=0.15)
            axis.legend(loc="best")
        figure.suptitle(trope.removeprefix("seed-taam-"))
        figure.savefig(plots / f"comparison-{trope.removeprefix('seed-taam-')}.png", dpi=150)
        plt.close(figure)


def plot_confusion(benchmark, plots):
    figure, axes = plt.subplots(1, 3, figsize=(16, 5), constrained_layout=True)
    for axis, (method, summary) in zip(axes, benchmark["summary"].items()):
        matrix = summary["confusionMatrix"]
        tropes = [key.removeprefix("seed-taam-") for key in matrix]
        counts = np.array([list(values.values()) for values in matrix.values()])
        fractions = counts / counts.sum(axis=1, keepdims=True)
        image = axis.imshow(fractions, vmin=0, vmax=1, cmap="Blues")
        for (row, column), count in np.ndenumerate(counts):
            axis.text(column, row, str(count), ha="center", va="center",
                      color="white" if fractions[row, column] > .55 else "#152335")
        axis.set(xticks=range(len(tropes)), yticks=range(len(tropes)), yticklabels=tropes,
                 xlabel="Predicted trope", ylabel="True trope",
                 title=f"{method} · {summary['top1Accuracy']:.1%} top-1")
        axis.set_xticklabels(tropes, rotation=35, ha="right")
    figure.colorbar(image, ax=axes, label="Share of true trope")
    figure.savefig(plots / f"confusion-{benchmark['partition']}.png", dpi=150)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--templates", type=Path, required=True)
    parser.add_argument("--production", type=Path)
    parser.add_argument("--benchmark", type=Path)
    args = parser.parse_args()
    segmentation = args.output / "segmentation.json"
    report = read_json(segmentation)
    bundle = read_json(args.templates)
    if bundle["segmentationSha256"] != sha256(segmentation):
        parser.error("Templates were generated from a different segmentation report")
    benchmark = read_json(args.benchmark) if args.benchmark else None
    if benchmark and benchmark["templateSha256"] != sha256(args.templates):
        parser.error("Benchmark was run on a different template bundle")
    production = read_json(args.production) if args.production else {}
    plots = args.output / "plots"
    plots.mkdir(parents=True, exist_ok=True)
    plot_boundaries(report, args.output, plots)
    plot_pitch_reviews(report, plots)
    plot_template_overlays(report, bundle, production, plots)
    if benchmark:
        plot_confusion(benchmark, plots)
    print(plots)


if __name__ == "__main__":
    main()
