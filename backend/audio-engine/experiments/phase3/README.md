# Offline hybrid scoring and independent evaluation

The scoring experiments run outside the application. The production matcher, pitch extraction, stored references, API, and mobile code remain the baseline. Use the same Python environment and optional plotting dependencies as [phase 2](../phase2/README.md). Run commands from `backend/audio-engine` on `feature/dba-reference-templates`.

## Reproduce development and freeze the candidates

Reuse the private `experiments/dba_output/owner-split/` and `experiments/dba_output/phase2/` artifacts. The first command recomputes the 47 held-out training-fold examples against the same fold-specific references, with their six waveform cuts. The exploratory branch scores the already viewed 55 examples and the same six cuts. It requires the frozen configuration from the training branch. A pair-by-pair check against phase 2 verifies the reference identity, original DTW distance, scores, pass decision, and Hebrew feedback. Evaluation also verifies the exact exploratory decisions and scores of A, I, J, and K.

```powershell
python -m experiments.phase3.collect cv --workers 5
python -m experiments.phase3.freeze
python -m experiments.phase3.collect exploratory --workers 5
python -m experiments.phase3.evaluate
python -m experiments.phase3.diagnose --phase2-false-rejections --probe-pyin-confidence
python -m experiments.phase3.ornament --workers 4
python -m experiments.phase3.plots
python -m pytest -q
```

The freeze stores scoring recipes and thresholds, the actual production reference used in the earlier runs, the other single-reference medoids, the DBA references, and integrity hashes. Keep it with the scoring source versions that generated it. Re-running the same input is allowed. For a different development snapshot or a changed scoring implementation, use a separate private output directory so the original freeze remains intact. `evaluate` reports latency for all frozen experiments. A, I, J, K, Hybrid, and Hybrid-DBA receive 55 serial expected-trope measurements each. The other variants use an evenly spaced common sample of 15. Reference descriptors are calculated before timing. The profiler separately records the time inside the original score function and the remainder of the comparison.

Adaptive tolerances, squared penalties, tolerance floors, caps, conditional evidence, redundant penalty suppression, and melodic features are fitted separately before limited combinations. The combined search prioritizes the 95% training-fold correct-acceptance target, rejection of quarter-length cuts, and lower incorrect and incomplete acceptance, followed by classification. Configuration selection uses the fixed integer grid from 70 to 99. The new local coverage descriptors use pitch and direction at salient reference transitions within thirds of the melody. The short-performance guard requires both a short frame ratio and weak support for a melodic section. Scoring keeps one reference and the five existing internal FastDTW comparisons. The experiments derive features from the winning alignment.

## Import the independent files

The tracked [manifest](independent-manifest.json) defines all ten filenames and expected category positions. Copy the ten owner-supplied unsegmented M4A recordings to `experiments/dba_dataset/independent/incoming/`. The manifest covers five valid and five invalid files with 115 valid and 35 intentionally incorrect performances. The recording protocol calls for shared text across tropes and about two seconds between performances.

```powershell
python -m experiments.phase3.ingest init
python -m experiments.phase3.ingest inventory
python -m experiments.phase3.ingest prepare
python -m experiments.phase3.ingest validate
```

The import checks the frozen scorer, inventory, source hashes, and the tracked manifest. It rejects duplicate or known development recordings. FFmpeg decodes complete recordings and passes per-segment WAVs through the original pitch extractor. If the source count differs, the import saves the detected boundaries, energy traces and alternative silence settings for review. The expected categories stay unset. A possible merged take or a pitch-extraction failure also requires review. Quality flags are retained even when an owner confirms a take, including human mistakes that yield no voiced pitch.

Render the energy and boundary charts when a file needs review:

```powershell
python -m experiments.phase3.plots --independent-segmentation experiments/dba_output/phase3/independent/independent-segmentation.json
```

To resolve a file, save a private JSON object keyed by filename. Each entry contains a `reason`, an `ordinals` map from confirmed detected segment IDs to their original 1-based intended indices, and optionally `nonPerformance` (segment IDs with reasons), `missingExpected` (intended indices with reasons), or `boundariesSeconds` (a complete ordered list of reviewed start/end intervals for that recording). Account for every candidate and expected index. Review can confirm a smaller dataset if a documented performance is absent. Use `boundariesSeconds` to correct split or merged takes using waveform and pitch evidence. Rerun with:

```powershell
python -m experiments.phase3.ingest prepare --review experiments/dba_dataset/independent/review.json
python -m experiments.phase3.ingest validate
```

## Run the independent benchmark

```powershell
python -m experiments.phase3.independent
```

The benchmark verifies the categorization, cohort, and frozen references again. It evaluates A, I, J, K, Hybrid, and Hybrid-DBA by default. Use `--configuration guard` to include the already frozen short-performance guard as an additional sensitivity comparison. A valid rendition is compared to its expected trope and the four other tropes for the offline classification benchmark. A human mistake is scored against its declared expected trope. Its acceptance rate is reported separately from wrong-trope and development waveform-cut results. The benchmark creates a Hebrew Markdown summary, per-trope and category rows, complete score and timing JSON, confusion matrices, ROC and precision–recall figures, score distributions, and false acceptance at 90, 95, 97, 98, and 99. A documented partial cohort is labelled as such. The final 150-performance evaluation remains pending while any source recording is unavailable.

Investigate individual scores without recomputing the whole benchmark:

```powershell
python -m experiments.phase3.diagnose --segment-id source-04-006 --configuration I
python -m experiments.phase3.diagnose --source independent --segment-id independent-01-001 --configuration Hybrid
```

Optional `--target` changes the expected trope, and `--variant` selects one of the existing development waveform cuts. The JSON and PNG explain the score and show the waveform when available, voiced pitch, alignment, robust ranges, opening and ending differences, transition support, timing and penalty contributions. Reports, audio, frozen contours, plots, and measurements remain in the private ignored directories.

The optional pYIN probe repeats extraction at confidence 0.05 for individual diagnosis. The normal scorer and regression dataset still use the original confidence cutoff. The separate ornament probe selects an internal prominent turn on an existing waveform, removes a small section around it, and compares acceptance with an approximately equally short uniformly faster version. Both are digital diagnostics kept apart from the main benchmark and the future human mistakes.
