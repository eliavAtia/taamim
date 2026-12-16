# Local cantillation audio lab

Run these commands from `backend/audio-engine` on `feature/dba-reference-templates`, with the same Python environment and experiment dependencies as [phase 3](../phase3/README.md). The lab uses the private phase 1 segments, phase 2 cuts and phase 3 frozen configuration. All lab output defaults to `experiments/dba_output/lab/`, and optional local recording imports use `experiments/dba_dataset/lab/`. Both directories are ignored by Git. The application entry points and the production recorder and scorer keep their existing behavior.

## Inspect recordings in the browser

```powershell
python -m experiments.lab.dashboard
```

Open `http://127.0.0.1:8765`. The server binds to the loopback address. Select the expected trope, reference and recording, then run the comparison. The review menu opens false rejects or false accepts from the existing exploratory benchmark for the active configuration and trope. Playback includes the attempt and the recording used for teaching. A DBA contour represents an evaluation template. The paired teaching player uses the available original single-reference recording. The pitch plot switches between relative semitones and Hz, with a comparison overlay for single and DBA templates in semitones. The dashboard also shows normalized DTW progress, pYIN confidence, support in the opening, middle and ending, individual penalties and frozen scores.

The default option uses the phase 3 frozen references for the five tropes. A matching training recording or active local catalog version can be selected as a temporary alternate reference. The remaining reference strategy uses its frozen template. A teaching path from the local catalog is resolved inside `experiments/dba_dataset/lab/`. The server exposes recording IDs and configured local files, with no endpoint for arbitrary filesystem paths. To analyze another local performance, place one already segmented WAV, M4A, OGG or MP3 file in that directory and reload the page. Those local attempts use production pitch extraction and its existing upload-compatible limits.

## Reproduce the technical measurements

```powershell
python -m experiments.lab.pitch_audit --workers 4
python -m experiments.lab.coverage_audit
python -m experiments.lab.qa
python -m experiments.lab.profile
python -m experiments.lab.fixture
python -m pytest -q
```

The pitch audit checks exact reproduction of the original extraction and compares adaptive voicing, a confidence-weighted tonic, evidence-gated octave repair and short-gap bridging, individually and together where applicable. Known synthetic pitch, silence, vibrato, transitions, ornaments and noise give frame-level ground truth. The recorded sample has no frame-level truth. Repairs are logged by frame. The confidence gate uses local pitch, energy and periodicity. The bridge requires stable confident endpoints and acoustic support through one or two frames. The octave probe requires a short bracketed excursion and stronger acoustic evidence for the alternate period. None of these variants feed the dashboard's default scores or affect the application.

The coverage audit compares complete extracts, fast and slow tempo-resampled contours, and the existing waveform truncations. It marks reference sections with insufficient melodic motion as unavailable. The dashboard's coverage combines transition support with a penalty for matching one sung frame to many reference frames. Its percentages are diagnostics. They do not change the frozen score or acceptance decision.

The profiling command runs both real Python endpoints in-process through ASGI using a locally encoded M4A and the same source WAV. Cold measurements use fresh Python processes, and warm measurements reuse the process. The report separates request parsing, the temporary upload write, decoding, silence trimming, pYIN, tonic, normalization, smoothing, DTW, score bookkeeping and JSON. External network, NestJS, and mobile timings are outside this measurement. The scoring-only comparison separately measures the same six experimental outputs with and without shared paths and cached reference features. Use `--pipeline-only`, `--batch-only`, or `--native-only` to repeat those components independently on an idle machine. The native scalar distance experiment remains an inspection probe. The production distance callback stays in use.

The quality command accepts `--segmentation` and `--output`. It reports source inventories, count discrepancies, PCM duplicates, overlaps, clipping, quiet recordings, suspicious octave jumps, insufficient voicing and an elevated noise-floor proxy. A high noise-floor signal calls for review of the declared inter-performance silences. It can also reflect continuous speech or room sound. Files remain in the inventory regardless of quality flags.

## Add or roll back an experimental reference

Use a private manifest beside already segmented source audio. Each entry has `file` and `partition` fields. The top level names the `tropeId`, `recordings`, and optional `teachingAudio` relative to the manifest directory. A single-reference version takes one training performance. DBA takes at least two eligible training performances. Give each new trope a stable ID with letters, digits, underscores or hyphens. Compatible contours use relative semitones and an optional tonic. A version stores a content hash, source audio hashes, the strategy and the separate teaching-audio path. Validation checks lengths, pitch values, timestamps, strategy, schema and stored content.

For example, create and activate a new DBA version in the **lab catalog**:

```powershell
python -m experiments.lab.references generate path/to/private-manifest.json dba v2
python -m experiments.lab.references validate seed-taam-example dba v2
python -m experiments.lab.references activate seed-taam-example dba v2
python -m experiments.lab.references rollback seed-taam-example dba v1
```

The activation and rollback commands select an existing immutable version through an atomic pointer replacement. Rollback requires an earlier version already present in the catalog. New trope identifiers and strategy versions use the same preparation and matching code. The phase 3 frozen snapshot and the production reference store are separate and are never updated through this CLI.

## Independent evaluation status

The lab fixture runs the complete frozen comparison through the existing independent pipeline using generated software fixtures in a temporary directory. It verifies import, category positions, all per-source counts, complete decoding past 60 seconds, metrics/report generation and serial decision parity. The generated software signals are not part of either cantillation dataset. Only a structural receipt is saved. Use [the phase 3 import instructions](../phase3/README.md) for the actual independent recordings. The ten recording slots and frozen configurations are already in place.
