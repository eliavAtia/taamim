from pathlib import Path
import re

from experiments.dba.common import DATASET, OUTPUT


LAB = OUTPUT / "lab"
FROZEN = OUTPUT / "phase3" / "frozen.json"
PHASE1 = OUTPUT / "owner-split"
LOCAL_AUDIO = DATASET / "lab"


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,95}", value):
        raise ValueError(f"Invalid identifier: {value!r}")
    return value


def local_file(directory, relative):
    root = directory.resolve()
    path = (root / Path(relative)).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise ValueError(f"File unavailable inside the configured directory: {relative!r}")
    return path
