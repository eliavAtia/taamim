# Offline DBA reference experiment

Run from `backend/audio-engine` using the project's Python 3.11+ environment. Install the existing engine requirements and the optional experiment requirements for plotting:

```powershell
python -m pip install -r requirements.txt -r experiments/dba/requirements.txt
```

Extract the owner-supplied ZIP into `experiments/dba_dataset/`. It should contain the private source `manifest.json` and all listed M4A files. `--dataset` changes the input location. The tracked [experiment manifest](manifest.json) defines canonical trope IDs and partition rules. The input manifest's `file` field is the filename to open. The `trope` or `provisional_trope` field maps the filename to the canonical ID. The optional `expected_performances` field records a review target and has no effect on boundary detection. Record the singer/session identifiers and independently reviewed labels in the private source manifest or accompanying dataset notes when available.

For the primary baseline, export the active references from the database used by the app. The SQL is read-only and exports the stored `pitchDataJson` and tonic exactly as the API reads them for `Taam.taamSoundId`. This example uses the local Compose container. Save the result in the ignored output directory.

```powershell
New-Item -ItemType Directory -Force experiments/dba_output | Out-Null
$snapshot = Get-Content -Raw experiments/dba/export_production.sql | docker exec -i taamim-postgres psql -X -U taamim -d taamim_db -At -v ON_ERROR_STOP=1
if ($LASTEXITCODE -ne 0) { throw 'Production reference export failed' }
$snapshot | Set-Content -Encoding UTF8 experiments/dba_output/production.json
```

```powershell
python -m experiments.dba.prepare
python -m experiments.dba.generate --version dba-v1
python -m experiments.dba.benchmark --templates experiments/dba_output/templates/dba-v1.json --production experiments/dba_output/production.json
python -m experiments.dba.plot --templates experiments/dba_output/templates/dba-v1.json --production experiments/dba_output/production.json --benchmark experiments/dba_output/benchmark-test.json
python -m pytest -q
```

Inspect `segmentation.json` and the boundary and pitch plots before interpreting the benchmark. The `plot` command can render review plots without a `--benchmark` file. `benchmark --partition validation` limits evaluation to the validation split and writes its own output. Adjust segmentation from waveform and pitch evidence before inspecting test scores. Keep a separate held-out test set if validation results guide template or preprocessing choices.

## Segmentation and partition policy

- FFmpeg decodes each complete source to 22,050 Hz mono PCM. The production extractor then reads each segment WAV independently, using its existing 512-sample hop, pYIN, and median tonic normalization. The production compressed upload path retains its 60-second cap.
- A 50 ms median-filtered RMS envelope on approximately 10 ms blocks finds sustained quiet gaps. The default gate is 29 dB below the recording's 95th-percentile RMS with a -60 dBFS lower bound, a 1 second minimum gap, and 90 ms of boundary padding. For the two recordings requiring within-session splits, a 0.65 second gap and a 3 dB higher gate separate repeated voiced phrases whose quiet gaps are shorter. These settings come from the energy traces and segment durations. All boundaries, exclusions, voiced frame counts, pYIN confidence, and flags are recorded privately. The matcher minimum of five voiced frames excludes segments that lack usable pitch. Flags such as internal pitch jumps and long segments prompt review.
- Designated evaluation files are test-only, and designated reference files are train-only. For the two shared recordings, alternate train and test in track order, starting with train, to spread sequential variation across both groups. Slots are assigned before excluding low-quality candidates. The two partitions share a recording session for each of these tropes. The current experiment uses the owner-specified train/test allocations. Use the single-partition `train`, `validation`, and `test` groups for future independent sessions or singers.
- Dataset labels and recording conditions come from the owner manifest. Melody verification by a knowledgeable listener and evaluation on independent singers are separate tasks. Pitch and tempo variation descriptions are unavailable by rendition. The benchmark therefore buckets actual held-out renditions by tonic (within or outside ±2 semitones of the training median) and voiced length (within or outside 75–125% of the training median). Voiced length is a proxy influenced by articulation and phrase text.

## Templates and scoring

- DBA initializes from a DTW-central take near the training median voiced length, filters whole-contour outliers with a median absolute deviation rule, then averages DTW-aligned contributions with equal weight per rendition and limits isolated errors. It uses relative semitones directly. The timing anchor supplies a real frame grid and voiced mask. The 220 Hz tonic formats the contour for the scorer and does not represent measured F0. It preserves the existing engine's relative semitone representation, voiced-frame length and timing behavior without additional runtime fitting.
- The existing matcher scores every approach using the same calibrated composite score, including the same pitch smoothing and five tonic shifts. The `single` method uses the actual exported reference when available and otherwise the DTW training medoid, selected without evaluation data. `multiple` takes the highest score across valid training takes and records its full serial comparison cost. `dba` makes one comparison. The existing engine's `isPassed` is the primary decision, with additional decisions at 90, 95 and 97. Negative cases are genuine held-out performances of the other four tropes. Classification uses the highest score across all targets, with ties resolved in manifest order and reported. Early rejections use the production distance sentinel and are excluded from DTW distance summaries.
- Comparison latency measures the warmed scoring function for one target, including its reference comparisons, with the methods interleaved across three repetitions by default. FastDTW calls are counted directly, including zero calls for early rejection. `--workers N` uses multiple processes for a throughput run and reports elapsed and thread CPU time for each comparison. `--workers 1 --sample-per-trope 2` measures a small serial subset selected by source order and saves a separate sample report. Full source decoding time and per-segment extraction and pYIN time are reported separately. The incomplete-performance diagnostic crops already extracted test contours at 25% and 50% of their voiced frames. It is a timing and melody coverage check on contours.
- The versioned bundle contains the `referenceContour` object accepted by the engine, named training provenance, timing anchor, algorithm parameters, convergence data, and the segmentation report hash. Preserve earlier bundles by using a new `--version` after changing the dataset or algorithm. Reproduce a given run with its bundle, settings, dependency versions and production snapshot. A prior bundle can be benchmarked again with the matching segmentation report. The application continues to use its stored references and audio; this experiment has no runtime loader or database write path.

## Private outputs

`experiments/dba_output/` holds the whole and segmented WAVs, energy tracks, segmentation metadata and contours, production snapshot, generated templates, raw benchmark rows, latency and quality summaries, confusion matrices, and plots. Both input and output directories are Git-ignored. Keep personal audio and derived data in those directories, including alternate runs created with `--output` if you choose a custom path.
