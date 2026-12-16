"""Report local audio hazards and partition overlap without filtering a corpus."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path

import numpy as np
import soundfile as sf

from experiments.dba.common import read_json, write_json
from .common import LAB, PHASE1


def audio_metrics(path):
    with sf.SoundFile(path) as stream:
        rate, channels = stream.samplerate, stream.channels
        digest = sha256(f"{rate}/{channels}:".encode())
        peak, clipped, total, sum_power = 0.0, 0, 0, 0.0
        rms = []
        for chunk in stream.blocks(blocksize=max(1, round(rate * .04)), dtype="float32", always_2d=True):
            digest.update(chunk.astype("<f4", copy=False).tobytes())
            peak = max(peak, float(np.max(np.abs(chunk))))
            clipped += int((np.abs(chunk) >= .999).sum())
            total += chunk.size
            power = float(np.sum(chunk ** 2, dtype=np.float64))
            sum_power += power
            rms.append(np.sqrt(power / chunk.size))
    quiet = float(np.quantile(rms, .18)) if rms else 0
    loud = float(np.quantile(rms, .82)) if rms else 0
    db = lambda x: float(20 * np.log10(max(float(x), 1e-8)))
    return {"durationSeconds": total / max(1, rate * channels), "peakDbFS": db(peak),
            "rmsDbFS": db(np.sqrt(sum_power / max(1, total))), "quietDbFS": db(quiet),
            "levelContrastDb": db(loud) - db(quiet), "clippedSamples": clipped, "pcmSha256": digest.hexdigest()}


def pitch_flags(segment):
    contour = segment.get("contour") or {"points": []}
    voiced = [p for p in contour["points"] if p.get("isVoiced") and p.get("f0Hz", 0) > 0]
    if len(voiced) < 5:
        return ["insufficient_voiced"]
    jumps = [(cur["timestampMs"] - prev["timestampMs"], abs(12 * np.log2(cur["f0Hz"] / prev["f0Hz"])))
             for prev, cur in zip(voiced, voiced[1:])]
    return ["possible_octave_jump"] if any(gap <= 500 and abs(semitones - 12) <= 1.15 for gap, semitones in jumps) else []


def inspect(report, wav_dir):
    rows = []
    digests = defaultdict(list)
    for source in report.get("sources", []):
        sid = source.get("sourceId")
        files = [(sid, None), *((item["segmentId"], item) for item in source.get("segments", []))]
        if source.get("expectedPerformances") is not None:
            counted = source.get("validPerformanceCount", source.get("detectedCount"))
            if counted != source["expectedPerformances"]:
                rows.append({"id": sid or source.get("filename"), "flags": ["count_discrepancy"], "expected": source["expectedPerformances"], "counted": counted})
        if not sid:
            rows.append({"id": source.get("file", source.get("filename")), "flags": ["missing_or_unprocessed"],
                         "status": source.get("status"), "error": source.get("error")})
            continue
        last = 0.0
        for file_id, segment in files:
            path = wav_dir / f"{file_id}.wav"
            flags = pitch_flags(segment) if segment else []
            partition = segment.get("partition") if segment else None
            if segment:
                start, end = segment.get("startSeconds", 0), segment.get("endSeconds", 0)
                if not 0 <= start < end or not .12 <= end - start <= 30:
                    flags.append("invalid_duration")
                if start < last:
                    flags.append("overlapping_boundaries")
                last = end
            if not path.is_file():
                rows.append({"id": file_id, "flags": flags + ["missing_decoded_audio"], "partition": partition})
                continue
            measured = audio_metrics(path)
            if measured["clippedSamples"]:
                flags.append("possible_clipping")
            if measured["peakDbFS"] < -21 or measured["rmsDbFS"] < -36:
                flags.append("low_level")
            if segment is None and measured["quietDbFS"] > -45 and measured["levelContrastDb"] < 27:
                flags.append("possible_noise_floor")
            row = {"id": file_id, "flags": flags, "partition": partition, **measured}
            rows.append(row)
            digests[measured["pcmSha256"]].append(row)
    for group in digests.values():
        # A one-segment full recording can be identical to its own cut by design.
        for cohort in ([row for row in group if row["partition"] is None], [row for row in group if row["partition"] is not None]):
            if len(cohort) > 1:
                overlap = len({row["partition"] for row in cohort}) > 1
                for row in cohort:
                    row["flags"].append("partition_overlap" if overlap else "duplicate_pcm")
    rows.extend({"id": name, "flags": ["missing_source"]} for name in report.get("missingFiles", []))
    rows.extend({"id": name, "flags": ["unexpected_filename"]} for name in report.get("unlistedAudio", report.get("unlistedAudioFiles", [])))
    return rows


LABELS = {"insufficient_voiced": "פחות מחמישה פריימים קוליים", "possible_octave_jump": "קפיצה חשודה סמוך לאוקטבה",
          "count_discrepancy": "פער בספירה הצפויה", "missing_or_unprocessed": "מקור חסר או שטרם פוענח",
          "invalid_duration": "משך חריג או לא תקין", "overlapping_boundaries": "גבולות חופפים",
          "missing_decoded_audio": "קובץ אודיו מפוענח חסר", "possible_clipping": "דגימות סמוכות לרוויה",
          "low_level": "עוצמה נמוכה", "possible_noise_floor": "רצפת אות גבוהה במקור שבו צפויים מרווחי שקט",
          "partition_overlap": "אודיו זהה במחיצות שונות", "duplicate_pcm": "אודיו מפוענח זהה",
          "missing_source": "הקלטת מקור חסרה", "unexpected_filename": "שם קובץ שאינו במניפסט"}


def markdown(rows):
    counts = Counter(flag for row in rows for flag in row["flags"])
    lines = ["# בקרת איכות אודיו", "", f"נבדקו {len(rows)} רשומות, כולל מקורות ומקטעים.", ""]
    lines += [f"- {LABELS[key]} ({count})" for key, count in counts.items()]
    lines += ["", "הדגלים נועדו לבדיקה ידנית. כל הרשומות נשמרות.", "", "| מזהה | ממצא |", "|---|---|"]
    lines += [f"| {row['id'].replace('|', '&#124;')} | " + ", ".join(LABELS[k] for k in row["flags"]) + " |"
              for row in rows if row["flags"]]
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--segmentation", type=Path, default=PHASE1 / "segmentation.json")
    parser.add_argument("--output", type=Path, default=LAB / "quality")
    args = parser.parse_args()
    rows = inspect(read_json(args.segmentation), args.segmentation.parent / "wav")
    write_json(args.output / "quality.json", rows)
    (args.output / "QUALITY.md").write_text(markdown(rows), encoding="utf8")
    print(f"Inspected {len(rows)} entries", flush=True)


if __name__ == "__main__":
    main()
