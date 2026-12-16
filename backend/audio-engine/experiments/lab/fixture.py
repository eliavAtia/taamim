"""Exercise all 150 independent imports with generated software test signals."""

from collections import Counter
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from imageio_ffmpeg import get_ffmpeg_exe
import numpy as np
import soundfile as sf

from experiments.dba.common import read_json, write_json
from experiments.phase3.ingest import initialize, prepare, validated_performances
from .common import FROZEN, LAB


def make_recordings(inbox, manifest):
    rate = 22050
    pair_pause = np.zeros(round(2.05 * rate), dtype=np.float32)
    for index, entry in enumerate(manifest["recordings"]):
        takes = [np.zeros(rate // 2)]
        for ordinal in range(entry["expectedPerformances"]):
            t = np.arange(round(rate * (1.06 + .035 * (ordinal % 4)))) / rate
            progress = t / t[-1]
            pitch = (148 + 7 * index + .32 * ordinal) * 2 ** ((1.5 * np.sin(np.pi * progress) - .2 * progress) / 12)
            envelope = np.minimum(1, np.minimum(t, t[-1] - t) / .09)
            phase = 2 * np.pi * np.cumsum(pitch) / rate
            take = .24 * envelope * (np.sin(phase) + .2 * np.sin(2 * phase))
            takes.extend((take, pair_pause))
        wav = inbox.parent / "source.wav"
        sf.write(wav, np.concatenate(takes), rate)
        subprocess.run([get_ffmpeg_exe(), "-v", "error", "-i", str(wav), "-c:a", "aac", str(inbox / entry["filename"])],
                       capture_output=True, check=True, timeout=60)


def main():
    with TemporaryDirectory(prefix="taamim-150-fixture-") as temp:
        root = Path(temp)
        inputs, outputs = root / "input", root / "outputs"
        initialize(inputs)
        manifest = read_json(inputs / "manifest.json")
        make_recordings(inputs / "incoming", manifest)
        report = prepare(inputs, FROZEN, outputs)
        items = validated_performances(report, FROZEN)
        assert len(items) == 150
        assert Counter(row["label"] for row in items) == {"valid": 115, "invalid": 35}
        long_sources = sum(source["durationSeconds"] > 60 for source in report["sources"])
        assert long_sources == 5
        subprocess.run([sys.executable, "-m", "experiments.phase3.independent", "--input", str(outputs), "--workers", "4"],
                       check=True, timeout=480)
        scored = read_json(outputs / "benchmark.json")
        result = {"fixtureOnly": True, "decodedRecordings": len(report["sources"]), "longerThan60Seconds": long_sources,
                  "performances": len(items), "humanLabelsSimulated": True, "scoredPairs": len(scored["rows"]),
                  "expectedDecisionsCrossChecked": sum(len(rows) for rows in scored["timingRows"].values()),
                  "configurationCount": len(scored["summary"]), "artifactsGenerated": all(
                      (outputs / file).is_file() for file in ("REPORT.md", "plots/confusion.png", "plots/roc-pr.png", "plots/scores.png"))}
        assert result["artifactsGenerated"]
    write_json(LAB / "independent-fixture.json", result)
    print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
