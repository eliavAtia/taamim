"""Plot threshold curves, examples of wrong matches, confusion, and incomplete rejection."""

import argparse
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from experiments.dba.common import read_json
from .truncation import CUTS, PHASE2


LABELS = ("Shnei gerishin", "Zakef katon", "Talsha", "Sof pasuk", "Revia")
COLORS = {"A": "#4C566A", "I": "#0072B2", "J": "#009E73", "K": "#D55E00"}


def curves(results, baseline, directory):
    figure, axes = plt.subplots(1, 2, figsize=(11, 4.5), constrained_layout=True)
    for key, color in COLORS.items():
        summary = results["exploratory"][key]
        curve = baseline["curve"] if key == "A" else summary["thresholdAnalysis"]["curve"]
        far, recall, precision = [[point[metric] for point in curve] for metric in ("falseAcceptance", "recall", "precision")]
        axes[0].plot(far, recall, color=color, label=f"{key} · AUC {summary['rocAuc']:.3f}")
        axes[0].scatter(summary["falseAcceptance"], summary["trueAcceptance"], color=color, s=25)
        axes[1].step(recall, [v if v is not None else 1 for v in precision], where="pre", color=color,
                     label=f"{key} · AP {summary['averagePrecision']:.3f}")
        axes[1].scatter(summary["trueAcceptance"], summary["precision"], color=color, s=25)
    axes[0].axvspan(0, .10, ymin=.95, ymax=1, color="#ADDE98", alpha=.65, label="Target region")
    axes[0].set(xlabel="False acceptance rate", ylabel="True acceptance rate", title="ROC")
    axes[1].set(xlabel="Recall", ylabel="Precision", title="Precision–recall")
    axes[1].axhline(.2, color="#999999", linewidth=.9, linestyle=":", label="Positive pair prevalence")
    for axis in axes:
        axis.set(xlim=(0, 1), ylim=(0, 1.02))
        axis.grid(alpha=.15)
        axis.legend(loc="lower right")
    figure.savefig(directory / "threshold-curves.png", dpi=160)
    plt.close(figure)


def false_matches(audit, directory):
    wrong = [row for row in audit if row["actualTropeId"] != row["targetTropeId"]]
    picked = []
    for actual, target in (("shnei-gerishin", "talsha"), ("talsha", "shnei-gerishin")):
        group = [row for row in wrong if row["actualTropeId"].endswith(actual) and row["targetTropeId"].endswith(target)]
        picked.extend(sorted(group, key=lambda row: row["accuracyScore"], reverse=True)[:2])
    for row in sorted(wrong, key=lambda row: row["accuracyScore"], reverse=True):
        if row not in picked:
            picked.append(row)
            if len(picked) == 6:
                break
    figure, axes = plt.subplots(len(picked), 2, figsize=(13, 2.45 * len(picked)), constrained_layout=True)
    for row, (pitch, alignment) in zip(picked, axes):
        true = row["actualTropeId"].removeprefix("seed-taam-")
        target = row["targetTropeId"].removeprefix("seed-taam-")
        user, ref, path = row["userSemitones"], row["referenceSemitones"], np.asarray(row["path"])
        pitch.plot(np.linspace(0, 1, len(user)), user, color="#D55E00", label=true)
        pitch.plot(np.linspace(0, 1, len(ref)), ref, color="#0072B2", label=target)
        pitch.set(xlabel="Fraction of voiced phrase", ylabel="Relative semitones", title=row["segmentId"])
        pitch.legend(loc="best")
        alignment.plot([0, 1], [0, 1], color="#999999", linestyle=":")
        alignment.plot(path[:, 1] / max(1, len(ref) - 1), path[:, 0] / max(1, len(user) - 1), color="#0072B2")
        alignment.set(xlabel="Reference progress", ylabel="Attempt progress", xlim=(0, 1), ylim=(0, 1),
                      title=f"Score {row['accuracyScore']:.1f} · path lag P90 {row['absoluteLagP90']:.2f} · timing {row['timingAccuracy']:.0f}")
    figure.savefig(directory / "false-matches.png", dpi=155)
    plt.close(figure)


def confusion(results, directory):
    summaries = results["exploratory"]
    figure, axes = plt.subplots(3, 5, figsize=(18, 11), constrained_layout=True)
    for axis, (key, summary) in zip(axes.flat, summaries.items()):
        values = np.array([list(row.values()) for row in summary["classification"]["matrix"].values()])
        fractions = values / values.sum(axis=1, keepdims=True)
        axis.imshow(fractions, vmin=0, vmax=1, cmap="Blues")
        for (i, j), count in np.ndenumerate(values):
            axis.text(j, i, str(count), ha="center", va="center", color="white" if fractions[i, j] >= .55 else "#263445")
        axis.set(xticks=range(5), yticks=range(5), yticklabels=LABELS,
                 title=f"{key} · {summary['classification']['accuracy']:.1%}")
        axis.set_xticklabels(LABELS, rotation=40, ha="right", fontsize=8)
        axis.tick_params(axis="y", labelsize=8)
    for axis in list(axes.flat)[len(summaries):]:
        axis.axis("off")
    figure.suptitle("Expected trope by row · predicted trope by column")
    figure.savefig(directory / "confusion-matrices.png", dpi=155)
    plt.close(figure)


def incomplete(results, directory):
    methods = ("A", "B", "H", "I", "J")
    colors = ("#4C566A", "#E69F00", "#CC79A7", "#0072B2", "#009E73")
    figure, ax = plt.subplots(figsize=(12, 5), constrained_layout=True)
    x = np.arange(len(CUTS))
    for index, (method, color) in enumerate(zip(methods, colors)):
        summary = results["exploratory"][method]["incomplete"]
        rates = [summary[k]["rejected"] / summary[k]["total"] for k in CUTS]
        ax.bar(x + .15 * (index - 2), rates, width=.14, color=color, label=method)
    ax.set(xticks=x, xticklabels=["First 25%", "First 50%", "First 75%", "Remove first 25%", "Remove last 15%", "Remove middle 25%"],
           ylabel="Fraction rejected", ylim=(0, 1.05))
    ax.legend(ncol=5, loc="lower left")
    ax.grid(axis="y", alpha=.15)
    figure.savefig(directory / "incomplete-rejection.png", dpi=155)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=PHASE2)
    args = parser.parse_args()
    directory = args.output / "plots"
    directory.mkdir(parents=True, exist_ok=True)
    results = read_json(args.output / "results.json")
    curves(results, read_json(args.output / "baseline-thresholds.json"), directory)
    false_matches(read_json(args.output / "audit.json"), directory)
    confusion(results, directory)
    incomplete(results, directory)


if __name__ == "__main__":
    main()
