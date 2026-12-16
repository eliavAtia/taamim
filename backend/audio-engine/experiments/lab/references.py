"""Private, versioned reference catalog and bounded preparation cache."""

import argparse
from collections import OrderedDict
from hashlib import sha256
import json
from math import isfinite
from numbers import Real
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock

import numpy as np

from dsp.dba_builder import build_dba, format_contour
from dsp.normalizer import normalize_pitch_points, smooth_semitone_contour
from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.benchmark import Reference
from experiments.dba.common import read_json, sha256 as file_sha256
from experiments.dba.prepare import convert_full_audio
from experiments.phase2.features import FEATURES, deltas, shape_descriptors
from .common import LAB, identifier, local_file
from experiments.phase3.collect import INDEPENDENT


STRATEGIES = ("single", "dba")
CONTOUR_SCHEMA = "relative-semitones-v1"


def contour_digest(reference):
    data = json.dumps([reference.id, reference.tonic, reference.points], sort_keys=True, allow_nan=False)
    return sha256(data.encode()).hexdigest()


def finite(value):
    return isinstance(value, Real) and not isinstance(value, bool) and isfinite(value)


def validate_reference(ref):
    identifier(ref.id)
    if ref.tonic is not None and (not finite(ref.tonic) or ref.tonic <= 0):
        raise ValueError("Reference tonic must be finite and positive when supplied")
    previous = -1
    voiced = 0
    for point in ref.points:
        timestamp = point.get("timestampMs")
        if timestamp is not None:
            if not finite(timestamp) or timestamp < 0 or timestamp < previous:
                raise ValueError("Reference timestamps must be finite and ordered")
            previous = timestamp
        if point.get("isVoiced", True):
            value = point.get("f0Hz") if ref.tonic is not None else point.get("semitoneRel")
            if not finite(value) or (ref.tonic is not None and value <= 0):
                raise ValueError("Reference voiced frames require finite, compatible pitch values")
            voiced += 1
    if voiced < 5:
        raise ValueError("Reference has fewer than five voiced frames")
    return voiced


class PreparedCache:
    def __init__(self, capacity=48):
        if capacity < 1:
            raise ValueError("Cache capacity must be positive")
        self.capacity = capacity
        self.entries = OrderedDict()
        self.lock = RLock()

    def get(self, ref, digest=None):
        key = digest or contour_digest(ref)
        with self.lock:
            if key in self.entries:
                self.entries.move_to_end(key)
                return self.entries[key]
            validate_reference(ref)
            points = normalize_pitch_points(ref.points, ref.tonic)
            values = [point["semitoneRel"] for point in points if point.get("isVoiced", True)]
            smooth = smooth_semitone_contour(values, window_size=5 if len(values) >= 12 else 3)
            shape = shape_descriptors(smooth, FEATURES)
            motion = deltas(smooth)
            shape.update(localChange=motion, salience=np.clip((np.abs(motion) - .20) / 1.30, 0, 1))
            entry = (Reference(ref.id, points, None), shape)
            self.entries[key] = entry
            if len(self.entries) > self.capacity:
                self.entries.popitem(last=False)
            return entry


class Catalog:
    def __init__(self, directory):
        self.directory = directory

    def strategy_dir(self, trope, strategy):
        if strategy not in STRATEGIES:
            raise ValueError("Unsupported reference strategy")
        return self.directory / identifier(trope) / strategy

    def add(self, trope, strategy, version, reference, *, teaching_audio=None, sources=()):
        root = self.strategy_dir(trope, strategy)
        root.mkdir(parents=True, exist_ok=True)
        identifier(version)
        if version == "active":
            raise ValueError("The version name active is reserved")
        voiced = validate_reference(reference)
        entry = {"schema": CONTOUR_SCHEMA, "tropeId": trope, "strategy": strategy, "version": version,
                 "voicedFrames": voiced, "digest": contour_digest(reference), "sourceDigests": list(sources),
                 "reference": {"id": reference.id, "points": reference.points, "tonic": reference.tonic},
                 "teachingAudio": teaching_audio}
        serialized = json.dumps(entry, ensure_ascii=False, indent=2, allow_nan=False)
        with (root / f"{version}.json").open("x", encoding="utf8") as target:
            target.write(serialized + "\n")
        return entry

    def load(self, trope, strategy, version=None):
        root = self.strategy_dir(trope, strategy)
        selected = version if version is not None else read_json(root / "active.json")["version"]
        if selected == "active":
            raise ValueError("Invalid selected reference version")
        value = read_json(root / f"{identifier(selected)}.json")
        ref = Reference(**value["reference"])
        if (value["schema"] != CONTOUR_SCHEMA or value["tropeId"] != trope or value["strategy"] != strategy
                or value["version"] != selected or contour_digest(ref) != value["digest"]
                or validate_reference(ref) != value["voicedFrames"]):
            raise ValueError("Reference metadata or content does not match its immutable version")
        return value

    def activate(self, trope, strategy, version):
        self.load(trope, strategy, version)
        root = self.strategy_dir(trope, strategy)
        with NamedTemporaryFile(dir=root, delete=False, mode="w", encoding="utf8") as temp:
            temp.write(json.dumps({"version": version}) + "\n")
            source = Path(temp.name)
        try:
            source.replace(root / "active.json")
        finally:
            source.unlink(missing_ok=True)


def generate(catalog, manifest, root, strategy, version):
    listed = manifest["recordings"]
    files = [(entry, local_file(root, entry["file"])) for entry in listed]
    seen = set()
    train = []
    for entry, path in files:
        digest = file_sha256(path)
        if digest in seen:
            raise ValueError("Duplicate audio in reference manifest")
        seen.add(digest)
        if entry["partition"] == "train":
            if path.is_relative_to(INDEPENDENT.resolve()) or path.stem.upper().endswith(("_VALID_TEST", "_INVALID_TEST")):
                raise ValueError("Independent recordings are reserved for evaluation")
            train.append((path, digest))
        elif entry["partition"] not in ("validation", "test", "independent-test"):
            raise ValueError("Unrecognized reference manifest partition")
    if not train or (strategy == "dba" and len(train) < 2) or (strategy == "single" and len(train) != 1):
        raise ValueError("Single generation needs one training file. DBA needs two or more.")
    trope = identifier(manifest["tropeId"])
    from tempfile import TemporaryDirectory
    with TemporaryDirectory(prefix="taamim-reference-") as scratch:
        contours = []
        for index, (path, _) in enumerate(train):
            wav = Path(scratch) / f"{index}.wav"
            convert_full_audio(path, wav)
            contour = extract_pitch_contour(str(wav))
            validate_reference(Reference(f"source-{index}", contour["points"], contour["tonicF0Hz"]))
            contours.append(contour)
    if strategy == "dba":
        fitted = build_dba([[p["semitoneRel"] for p in c["points"] if p["isVoiced"]] for c in contours])
        if len(fitted.retained_indices) < 2:
            raise ValueError("Fewer than two training contours survived DBA")
        contour = format_contour(fitted, contours[fitted.anchor_index])
        digest_list = [train[index][1] for index in fitted.retained_indices]
    else:
        contour, digest_list = contours[0], [train[0][1]]
    teaching = manifest.get("teachingAudio")
    if teaching:
        local_file(root, teaching)
    ref = Reference(f"{trope}-{strategy}", contour["points"], contour["tonicF0Hz"])
    return catalog.add(trope, strategy, version, ref, teaching_audio=teaching, sources=digest_list)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=LAB / "references")
    commands = parser.add_subparsers(dest="action", required=True)
    new = commands.add_parser("generate")
    new.add_argument("manifest", type=Path)
    new.add_argument("strategy", choices=STRATEGIES)
    new.add_argument("version")
    for action in ("activate", "rollback", "validate"):
        command = commands.add_parser(action)
        command.add_argument("trope")
        command.add_argument("strategy", choices=STRATEGIES)
        command.add_argument("version", nargs="?" if action == "validate" else None)
    args = parser.parse_args()
    catalog = Catalog(args.catalog)
    if args.action == "generate":
        result = generate(catalog, read_json(args.manifest), args.manifest.parent, args.strategy, args.version)
    elif args.action == "validate":
        result = catalog.load(args.trope, args.strategy, args.version)
    else:
        catalog.activate(args.trope, args.strategy, args.version)
        result = catalog.load(args.trope, args.strategy)
    print({key: result[key] for key in ("tropeId", "strategy", "version", "voicedFrames", "digest")})


if __name__ == "__main__":
    main()
