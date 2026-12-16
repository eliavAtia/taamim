"""Render private development and independent benchmark plots."""

import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from experiments.dba.common import read_json
from experiments.phase2.truncation import CUTS
from .collect import PHASE3


LABELS = ("Shnei gerishin", "Zakef katon", "Talsha", "Sof pasuk", "Revia")
METHODS = ("A", "I", "J", "K", "Hybrid", "Hybrid-DBA")
COLORS = ("#4C566A", "#0072B2", "#009E73", "#CC79A7", "#D55E00", "#E69F00")


def draw_curve(axes, curve, name, color):
    valid = [point for point in curve if point["recall"] is not None and point["falseAcceptance"] is not None]
    if not valid:
        return
    recall = [v["recall"] for v in valid]
    axes[0].plot([v["falseAcceptance"] for v in valid], recall, color=color, label=name)
    axes[1].step(recall, [v["precision"] if v["precision"] is not None else 1 for v in valid],
                 where="pre", color=color, label=name)


def style_curves(axes):
    axes[0].fill_between([0, .1], .95, 1, color="#C4E8AA", alpha=.8)
    axes[0].set(xlabel="False acceptance rate", ylabel="True acceptance rate", xlim=(0, 1), ylim=(0, 1.02))
    axes[1].set(xlabel="Recall", ylabel="Precision", xlim=(0, 1), ylim=(0, 1.02))
    for axis in axes:
        if axis.lines:
            axis.legend(loc="lower right", fontsize=8)
        axis.grid(alpha=.17)


def confusion_plots(summaries, path):
    entries = list(summaries.items())
    cols = min(3, len(entries))
    nrows = (len(entries) + cols - 1) // cols
    figure, axes = plt.subplots(nrows, cols, figsize=(5.3 * cols, 4.25 * nrows), constrained_layout=True, squeeze=False)
    for axis, (name, summary) in zip(axes.flat, entries):
        if summary is None:
            axis.set_title(f"{name} · insufficient valid data")
            axis.axis("off")
            continue
        matrix = np.array([list(row.values()) for row in summary["matrix"].values()])
        totals = matrix.sum(axis=1, keepdims=True)
        shares = np.divide(matrix, totals, out=np.zeros_like(matrix, dtype=float), where=totals > 0)
        axis.imshow(shares, vmin=0, vmax=1, cmap="Blues")
        for (i, j), value in np.ndenumerate(matrix):
            axis.text(j, i, str(value), ha="center", va="center", color="white" if shares[i, j] > .55 else "#263445")
        axis.set(xticks=range(5), yticks=range(5), yticklabels=LABELS, xlabel="Predicted", ylabel="Declared valid trope",
                 title=f"{name} · {summary['accuracy']:.1%}")
        axis.set_xticklabels(LABELS, rotation=35, ha="right", fontsize=8)
    for axis in list(axes.flat)[len(entries):]:
        axis.axis("off")
    figure.savefig(path, dpi=150)
    plt.close(figure)


def independent_plots(result, directory):
    directory.mkdir(parents=True, exist_ok=True)
    figure, axes = plt.subplots(2, 2, figsize=(12, 9), constrained_layout=True)
    methods = list(result["summary"])
    for axis_row, family in zip(axes, ("humanMistakes", "wrongTrope")):
        for index, (name, summary) in enumerate(result["summary"].items()):
            draw_curve(axis_row, summary["curves"][family], name, COLORS[index % len(COLORS)])
        style_curves(axis_row)
        group = "Human-performed mistakes" if family == "humanMistakes" else "Valid performance compared to another trope"
        axis_row[0].set_title(f"ROC · {group}")
        axis_row[1].set_title(f"Precision–recall · {group}")
    figure.savefig(directory / "roc-pr.png", dpi=150)
    plt.close(figure)
    confusion_plots({name: item["classification"] for name, item in result["summary"].items()}, directory / "confusion.png")
    figure, axes = plt.subplots(1, 3, figsize=(15, 5), constrained_layout=True)
    for axis, role, title in zip(axes, ("valid_expected", "human_invalid", "wrong_trope"),
                                 ("Valid renditions", "Human mistakes", "Wrong trope")):
        values = [[row["score"] for row in result["rows"] if row["configuration"] == name and row["role"] == role] for name in methods]
        axis.boxplot(values)
        axis.set(xticks=range(1, len(methods) + 1), ylabel="Similarity score", title=title, ylim=(0, 101))
        axis.set_xticklabels(methods, rotation=35, ha="right")
    figure.savefig(directory / "scores.png", dpi=150)
    plt.close(figure)


def development_plots(result, directory):
    directory.mkdir(parents=True, exist_ok=True)
    summaries = result["exploratory"]
    figure, axes = plt.subplots(1, 2, figsize=(12, 4.6), constrained_layout=True)
    for name, color in zip(METHODS, COLORS):
        item = summaries[name]
        draw_curve(axes, item["thresholdAnalysis"]["curve"], name, color)
        axes[0].scatter(item["falseAcceptance"], item["trueAcceptance"], s=25, color=color)
        axes[1].scatter(item["recall"], item["precision"], s=25, color=color)
    style_curves(axes)
    axes[0].set_title("ROC · exploratory benchmark")
    axes[1].set_title("Precision–recall · exploratory benchmark")
    figure.savefig(directory / "roc-pr.png", dpi=160)
    plt.close(figure)
    confusion_plots({name: summaries[name]["classification"] for name in METHODS}, directory / "confusion.png")
    figure, axis = plt.subplots(figsize=(12, 5), constrained_layout=True)
    positions = np.arange(len(CUTS))
    for index, (name, color) in enumerate(zip(METHODS, COLORS)):
        cut_counts = summaries[name]["incomplete"]
        rejection = [1 - cut_counts[key]["accepted"] / cut_counts[key]["total"] for key in CUTS]
        axis.bar(positions + .12 * (index - 2.5), rejection, width=.11, color=color, label=name)
    axis.set(xticks=positions, xticklabels=("First 25%", "First 50%", "First 75%", "Remove first 25%",
                                          "Remove last 15%", "Remove middle 25%"), ylabel="Fraction rejected", ylim=(0, 1.06))
    axis.legend(ncol=6, loc="lower center")
    axis.grid(axis="y", alpha=.17)
    figure.savefig(directory / "incomplete.png", dpi=160)
    plt.close(figure)


def segmentation_plots(report_path):
    report = read_json(report_path)
    directory = report_path.parent
    sources = [source for source in report["sources"] if "sourceId" in source]
    if not sources:
        raise ValueError("No decoded recordings are available for segmentation review")
    review_dir = directory / "plots" / "segmentation"
    review_dir.mkdir(parents=True, exist_ok=True)
    for source in sources:
        source_id = source["sourceId"]
        figure, ax = plt.subplots(figsize=(15, 3.15), constrained_layout=True)
        with np.load(directory / "wav" / f"{source_id}-energy.npz") as data:
            x = np.arange(len(data["energy"])) * float(data["hop"]) / report["sampleRate"]
            ax.plot(x, np.maximum(-85, data["energy"]), color="#4C566A", linewidth=.65)
            ax.axhline(float(data["threshold"]), linestyle=":", linewidth=.8, color="#17202B")
        for item in source["segments"]:
            a, b = item["startSeconds"], item["endSeconds"]
            color = "#D55E00" if item["flags"] or item["exclusionReasons"] else "#0072B2"
            ax.axvspan(a, b, color=color, alpha=.17)
            ordinal = str(item.get("expectedOrdinal") or item["detectedOrdinal"])
            ax.text((a + b) / 2, -12, ordinal, color=color, ha="center", fontsize=7)
        ax.set(xlabel="Time in decoded source (s)", ylabel="Energy (dBFS)", ylim=(-85, 0),
               title=f"{source['filename']} · {source['status']} · {source['detectedCount']} detected / "
                     f"{source['expectedPerformances']} expected")
        figure.savefig(review_dir / f"{source_id}.png", dpi=155)
        plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=PHASE3)
    parser.add_argument("--independent-segmentation", type=Path, help="Render boundaries for independent import review")
    args = parser.parse_args()
    if args.independent_segmentation:
        segmentation_plots(args.independent_segmentation)
    else:
        development_plots(read_json(args.output / "results.json"), args.output / "plots")


if __name__ == "__main__":
    main()
