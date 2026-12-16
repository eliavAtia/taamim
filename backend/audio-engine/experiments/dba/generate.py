"""Generate versioned, offline DBA references from training partitions only."""

import argparse
from dataclasses import asdict
from datetime import date
from pathlib import Path
import re

from dsp.dba_builder import DBAParameters, build_dba, format_contour, voiced_semitones
from .common import OUTPUT, read_json, sha256, valid_segments, validate_partitions, write_json


def generate_templates(report, parameters, version, generation_date):
    validate_partitions(report)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", version):
        raise ValueError("Template version must be a filename-safe identifier")
    date.fromisoformat(generation_date)
    training = valid_segments(report, "train")
    templates = {}
    for trope_id in report["manifest"]["tropeIds"].values():
        candidates = [segment for segment in training if segment["tropeId"] == trope_id]
        if len(candidates) < 2:
            raise ValueError(f"At least two training segments are required for {trope_id}")
        result = build_dba([voiced_semitones(segment["contour"]) for segment in candidates], parameters)
        if len(result.retained_indices) < 2:
            raise ValueError(f"Fewer than two training segments survived outlier rejection for {trope_id}")
        anchor = candidates[result.anchor_index]
        contour = format_contour(result, anchor["contour"])
        retained = set(result.retained_indices)
        templates[trope_id] = {
            "tropeId": trope_id,
            "templateVersion": version,
            "datasetVersion": report["manifest"]["datasetVersion"],
            "generationDate": generation_date,
            "trainingPerformances": len(retained),
            "sourceSegmentIds": [candidates[index]["segmentId"] for index in result.retained_indices],
            "rejectedOutlierSegmentIds": [s["segmentId"] for i, s in enumerate(candidates) if i not in retained],
            "trainingMedoidSegmentId": candidates[result.medoid_index]["segmentId"],
            "timingAnchorSegmentId": anchor["segmentId"],
            "templateDurationMs": contour["durationMs"],
            "templateVoicedFrames": len(result.values),
            "templatePointCount": len(contour["points"]),
            "parameters": asdict(parameters),
            "convergence": {"converged": result.converged, "iterations": len(result.mean_step_semis),
                            "meanStepsSemitones": result.mean_step_semis},
            "referenceContour": contour,
        }
    return {"schemaVersion": 1, "templates": templates}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--version", required=True)
    parser.add_argument("--generation-date", default=date.today().isoformat())
    parser.add_argument("--iterations", type=int, default=30)
    parser.add_argument("--tolerance", type=float, default=0.01)
    parser.add_argument("--radius", type=int, default=2)
    args = parser.parse_args()
    segmentation = args.output / "segmentation.json"
    parameters = DBAParameters(max_iterations=args.iterations, tolerance=args.tolerance, radius=args.radius)
    bundle = generate_templates(read_json(segmentation), parameters, args.version, args.generation_date)
    bundle["segmentationSha256"] = sha256(segmentation)
    path = args.output / "templates" / f"{args.version}.json"
    write_json(path, bundle)
    for trope_id, reference in bundle["templates"].items():
        print(f"{trope_id}: {reference['trainingPerformances']} takes, "
              f"{reference['templateVoicedFrames']} voiced frames, {reference['convergence']['iterations']} iterations")
    print(path)


if __name__ == "__main__":
    main()
