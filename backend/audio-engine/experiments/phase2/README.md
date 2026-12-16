# Offline scoring discrimination experiment

This experiment uses the phase 1 single-reference benchmark at `ec1c90cd86c8a8f9e7ca8dccc45cfcbcfbead96b`. Run the commands from `backend/audio-engine` in the same Python environment as phase 1. The plotting command requires the optional Matplotlib dependency from [the DBA experiment](../dba/README.md).

The default input is the ignored `experiments/dba_output/owner-split/` directory. It contains the validated `segmentation.json`, per-segment WAVs, `production.json`, `templates/dba-v2.json`, and `benchmark-test.json` from phase 1. The default output is `experiments/dba_output/phase2/`. Commands that accept `--input` and `--output` can use other local private directories. Verify the segmentation and production reference snapshot when switching inputs.

```powershell
python -m experiments.phase2.metrics
python -m experiments.phase2.truncation --workers 4
python -m experiments.phase2.collect cv --workers 5
python -m experiments.phase2.fit
python -m experiments.phase2.collect exploratory --workers 5
python -m experiments.phase2.evaluate
python -m experiments.phase2.audit --workers 4
python -m experiments.phase2.plot
python -m pytest -q
```

Run the serial `evaluate` command on an idle machine for a comparable latency measurement. The main outputs are the threshold sweep and curves, the frozen configuration and fold provenance, the exploratory results and per-target timing rows, the wrong-match audit and the PNG figures. WAV variants are processed through temporary files and the pitch contours stay in the private outputs. Keep all source audio, derived contours, snapshots, scores, and figures in ignored directories.

## Data and selection

- The 47 original training performances are distributed into five folds in source order within each trope. For a fold, reuse the selected database reference for sof pasuk and recompute all other training medoids from the other four folds. Complete and incomplete variants of a performance share its fold. Each out-of-fold complete example is scored against all five target references. Incomplete examples are scored against their own target reference.
- An integer threshold from 70 through 99 is selected to maintain at least 95% correct acceptance in the training-only out-of-fold rows where possible, then minimize incorrect acceptance. The experimental per-trope option uses a 90% floor separately for each trope. Because thresholds and weights are selected on aggregate out-of-fold predictions, the reported training cross-validation metrics also describe the data used for selection. The known set of 55 phase 1 performances is an exploratory regression set. A separate set from independent readers or sessions is required for a deployment decision.
- Fit each feature independently first and then add features one at a time in a bounded search with at most four active penalties. The search prioritizes the correct-acceptance floor, then false acceptance, incomplete acceptance, and top-1 accuracy. Feature ablations reuse the remaining fitted weights and reselect only the threshold on training data. Configurations I and J apply identical weights and an identical cutoff to isolate the effect of the DBA reference. Only the five-fold training results determine the frozen configuration. Exploratory collection requires that frozen configuration and records its hash.
- Classification ranks adjusted scores across the five targets and resolves ties in manifest order. Decision thresholds apply to whether a performance matches a given target. Precision uses the experiment's 1:4 ratio of positives to negatives, and a similarity score does not estimate the probability of correctness in the app.

## Configurations

| ID | Measurement |
|---|---|
| A | Original production matcher and threshold. |
| B, B-trope | Same score with one fitted threshold or individual fitted thresholds. |
| C | Sign disagreement over local melodic changes, aligned by the original winning path. |
| D | Difference in signed finite changes over a fraction of the phrase, using the original path. |
| E | Difference in the robust 5th–95th percentile pitch range. |
| F | Difference in the count and aligned positions of prominent peaks and valleys. |
| G | Penalty for large normalized progress lag and redundant path steps. The production FastDTW approximation radius and algorithm stay fixed. This is a path penalty rather than a global alignment constraint. |
| H | Coverage of pitched reference frames, including the least-supported quarter and frames matched using repetitive runs of the same sung frame. |
| I | Combined selection from the training folds with a single reference. |
| J | Same configuration as I with a single DBA reference for each trope. |
| K | Differences in opening and closing pitch medians and changes. |

The additions use a snapshot of the winning production alignment and do not call DTW again. Runtime scoring measures one comparison against the expected target only. Reference pitch features are precomputed before timing. Additional research targets are scored exclusively by the offline collectors. The production Python matcher, FastAPI endpoints, and mobile app are unchanged.

## Incomplete performances and error audit

Measure cuts against the acoustically trimmed waveform span. Retain its first 25%, 50%, or 75%, remove the first 25%, remove the last 15%, or remove the middle 25% with a 15 ms join. Re-run the original pYIN and tonic pipeline on every audio variant. Report results separately from the phase 1 diagnostic, which cropped the extracted pitch points and retained the original tonic. No artificial recordings enter the main test set. The duration-based check for fast complete performances uses less than 75% of the training median voiced frame count for the trope. Words and articulation can affect this proxy.

The audit reruns actual accepted phase 1 pairs. It records the winning shift and path, timing, aligned correlation, pitch range and pitch distance, and compares the original score with separate runs disabling tonic drift search and median smoothing. These are post-hoc diagnostics on the known benchmark and are excluded from model selection.
