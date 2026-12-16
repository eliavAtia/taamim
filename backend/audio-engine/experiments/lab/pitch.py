"""Conservative experimental pitch repair with explicit frame-level evidence."""

from dataclasses import dataclass

import librosa
import numpy as np

from dsp.normalizer import compute_median_tonic, normalize_to_semitones


HOP = 512
FRAME = 2048
MODES = ("production", "adaptive", "weighted", "octave", "gaps", "combined")


@dataclass(frozen=True)
class Track:
    audio: np.ndarray
    sample_rate: int
    offset: int
    f0: np.ndarray
    voiced: np.ndarray
    confidence: np.ndarray
    rms: np.ndarray


def track_audio(audio, rate):
    if audio.ndim != 1 or not len(audio) or not np.all(np.isfinite(audio)):
        raise ValueError("Pitch analysis requires nonempty finite mono audio")
    y, edge = librosa.effects.trim(audio, top_db=30) if np.any(audio) else (audio, (0, len(audio)))
    f0, voiced, probability = librosa.pyin(y, fmin=65, fmax=600, sr=rate, hop_length=HOP, fill_na=0.0)
    rms = librosa.feature.rms(y=y, frame_length=FRAME, hop_length=HOP)[0]
    return Track(y, rate, int(edge[0]), np.nan_to_num(f0), voiced, np.nan_to_num(probability), rms)


def semitone_difference(a, b):
    return abs(12 * np.log2(a / b))


def periodicity(track, index, pitch):
    pitch = float(pitch)
    if not 65 < pitch < 600:
        return 0.0
    center = index * HOP
    wave = track.audio[max(0, center - FRAME // 2):center + FRAME // 2]
    lag = int(round(track.sample_rate / pitch))
    if len(wave) <= 3 * lag:
        return 0.0
    wave = wave - np.mean(wave)
    a, b = wave[:-lag], wave[lag:]
    power = np.linalg.norm(a) * np.linalg.norm(b)
    return float(np.dot(a, b) / power) if power > 1e-8 else 0.0


def runs(mask):
    boundaries = np.flatnonzero(np.diff(np.r_[False, mask, False]))
    return zip(boundaries[::2], boundaries[1::2])


def weighted_tonic(f0, voiced, confidence):
    usable = voiced & (f0 > 65) & (f0 < 600)
    if not np.any(usable):
        return compute_median_tonic(f0, voiced)
    order = np.argsort(f0[usable], kind="stable")
    f = f0[usable][order]
    weights = np.maximum(.05, confidence[usable][order])
    return float(f[np.searchsorted(np.cumsum(weights), weights.sum() / 2)])


def summarize(track, mode):
    if mode not in MODES:
        raise ValueError(f"Unrecognized pitch mode: {mode}")
    f0 = track.f0.copy()
    original = track.voiced & (track.confidence >= .25)
    selected = original.copy()
    acoustic_gate = max(.002, .13 * float(np.quantile(track.rms, .85)))
    active = track.rms >= acoustic_gate
    repairs = {"adaptiveFrames": [], "octaveCandidates": [], "octaveFrames": [], "bridgedFrames": []}
    if mode in ("adaptive", "combined"):
        for i in np.flatnonzero(track.voiced & (track.confidence >= .08) & ~original & active & (f0 > 65)):
            nearby = original[max(0, i - 4):i + 5]
            neighbors = f0[max(0, i - 4):i + 5][nearby]
            if len(neighbors) and np.min(np.abs(12 * np.log2(neighbors / f0[i]))) <= 1.1 and periodicity(track, i, f0[i]) >= .68:
                selected[i] = True
                repairs["adaptiveFrames"].append(int(i))
    if mode in ("octave", "combined"):
        for width in (1, 2, 3):
            for start in range(1, len(f0) - width):
                end = start + width
                if not np.all(selected[start - 1:end + 1] & (f0[start - 1:end + 1] > 0)):
                    continue
                left, right = f0[start - 1], f0[end]
                if semitone_difference(left, right) > .7:
                    continue
                middle = f0[start:end]
                anchor = np.sqrt(left * right)
                jumps = 12 * np.log2(middle / anchor)
                shift = np.sign(jumps[0]) * 12
                if abs(shift) != 12 or not np.all(np.abs(jumps - shift) <= .85):
                    continue
                corrected = middle / 2 ** (shift / 12)
                frames = list(range(start, end))
                repairs["octaveCandidates"].extend(frames)
                if all(active[i] and periodicity(track, i, fix) >= .7 and
                       periodicity(track, i, fix) - periodicity(track, i, f0[i]) >= .13
                       for i, fix in zip(frames, corrected)):
                    f0[start:end] = corrected
                    repairs["octaveFrames"].extend(frames)
    if mode in ("gaps", "combined"):
        for start, end in runs(~selected):
            if start == 0 or end >= len(f0) or end - start > 2 or not np.all(active[start:end]):
                continue
            left, right = f0[start - 1], f0[end]
            if min(left, right) <= 65 or semitone_difference(left, right) > .55:
                continue
            if np.min(track.confidence[[start - 1, end]]) < .35:
                continue
            # Keep any strong conflicting raw melody evidence. Bridge only near-stable notes.
            fills = np.geomspace(left, right, end - start + 2)[1:-1]
            if any(track.voiced[i] and f0[i] > 65 and semitone_difference(f0[i], fill) > .75
                   for i, fill in zip(range(start, end), fills)):
                continue
            if all(periodicity(track, i, fill) >= .76 for i, fill in zip(range(start, end), fills)):
                f0[start:end] = fills
                selected[start:end] = True
                repairs["bridgedFrames"].extend(range(start, end))
    tonic = (weighted_tonic(f0, selected, track.confidence) if mode == "weighted"
             else compute_median_tonic(f0, selected))
    semitones = normalize_to_semitones(f0, tonic, selected)
    times = (np.arange(len(f0)) * HOP / track.sample_rate * 1000).astype(np.int32)
    voiced_indexes = np.flatnonzero(selected)
    start, end = ((voiced_indexes[0], voiced_indexes[-1] + 1) if len(voiced_indexes) else (0, len(f0)))
    points = [{"timestampMs": int(times[i] - times[start]), "semitoneRel": round(float(semitones[i]), 2),
               "f0Hz": round(float(f0[i]), 2), "confidence": round(float(track.confidence[i]), 3),
               "isVoiced": bool(selected[i])} for i in range(start, end)]
    return {"contour": {"tonicF0Hz": round(tonic, 2), "sampleRate": track.sample_rate,
                        "durationMs": points[-1]["timestampMs"] + round(HOP / track.sample_rate * 1000) if points else 0,
                        "points": points}, "repairs": repairs, "frameOffset": int(start),
            "voicedFrames": int(selected.sum())}
