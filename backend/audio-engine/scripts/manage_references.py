"""CLI wrapper for managing Ta'amim cantillation reference templates and melodic variants."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dsp.reference_registry import main


if __name__ == "__main__":
    raise SystemExit(main())
