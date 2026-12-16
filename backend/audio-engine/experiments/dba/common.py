import hashlib
import json
from pathlib import Path


HERE = Path(__file__).resolve().parent
DATASET = HERE.parent / "dba_dataset"
OUTPUT = HERE.parent / "dba_output"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def validate_partitions(report):
    """Reject duplicate, overlapping, copied, or out-of-policy renditions."""
    if report["unlistedAudioFiles"]:
        raise ValueError("Source audio absent from manifest; see the segmentation report")
    seen_ids = set()
    cycles = report["manifest"]["partitionCycles"]
    groups = {}
    for source in report["sources"]:
        if source["status"] != "segmented":
            raise ValueError(f"Source {source['sourceId']} is {source['status']}; see the segmentation report")
        cycle = cycles[source["group"]]
        if source["sha256"] in groups:
            raise ValueError("Identical source files appear more than once")
        groups[source["sha256"]] = source
        previous_end = 0.0
        for ordinal, segment in enumerate(source["segments"]):
            segment_id = segment["segmentId"]
            if segment_id in seen_ids or segment["startSeconds"] < previous_end:
                raise ValueError(f"Duplicate or overlapping segment: {segment_id}")
            if segment["partition"] != cycle[ordinal % len(cycle)]:
                raise ValueError(f"Unexpected partition for {segment_id}")
            if segment["endSeconds"] <= segment["startSeconds"]:
                raise ValueError(f"Invalid segment boundaries: {segment_id}")
            if segment["tropeId"] != source["tropeId"]:
                raise ValueError(f"Mismatched trope for {segment_id}")
            seen_ids.add(segment_id)
            previous_end = segment["endSeconds"]


def valid_segments(report, partition):
    return [
        segment
        for source in report["sources"]
        for segment in source["segments"]
        if segment["partition"] == partition and not segment["exclusionReasons"]
    ]
