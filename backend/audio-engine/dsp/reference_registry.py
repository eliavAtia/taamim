"""Versioned Reference & Melodic Variant Registry for Ta'amim DTW scoring."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import tempfile
from typing import Any, Dict, List, Literal, Optional
import unicodedata

from pydantic import BaseModel, Field


VariantKind = Literal["single", "dba", "word_specific", "variation"]
MIN_VOICED_FRAMES = 15
_DRIVE_OR_ABS_RE = re.compile(r"^(?:[A-Za-z]:[/\\]|/|\\\\)")


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text.strip())


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _validate_safe_audio_ref(value: Optional[str], field_name: str) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    lower = cleaned.lower()
    if ".." in cleaned.split("/") or ".." in cleaned.split("\\"):
        raise ValueError(f"{field_name} cannot contain path traversal segments")
    if lower.endswith(".m4a") or "dba_dataset" in lower or "incoming" in lower:
        raise ValueError(f"{field_name} cannot reference private .m4a or research dataset files")
    if _DRIVE_OR_ABS_RE.match(cleaned) and not cleaned.startswith("/audio/"):
        raise ValueError(f"{field_name} must be a relative storage path or API/HTTPS URL")
    return cleaned


class TeachingAudioRef(BaseModel):
    """Playback reference metadata kept strictly separate from mathematical DTW contours."""

    audioUrl: str
    relativePath: Optional[str] = None
    cantorNameHebrew: Optional[str] = None
    durationMs: Optional[int] = None
    labelHebrew: Optional[str] = None


class PitchVariantTemplate(BaseModel):
    """Validated pitch contour template representing one approved melodic variant."""

    tropeId: str
    variantId: str
    labelHebrew: str
    labelEnglish: str
    kind: VariantKind = "single"
    tonicF0Hz: float
    points: List[Dict[str, Any]]
    version: str = "1.0.0"
    updatedAt: str = Field(default_factory=_utc_now_iso)
    checksum: str = ""
    voicedFrameCount: int = 0
    wordHebrew: Optional[str] = None
    isActive: bool = True
    teachingAudio: Optional[TeachingAudioRef] = None


class TropeRegistryEntry(BaseModel):
    """Collection of approved teaching playback metadata and melodic templates for a trope."""

    tropeId: str
    nameHebrew: str
    nameEnglish: str
    teachingAudio: Optional[TeachingAudioRef] = None
    variants: List[PitchVariantTemplate] = Field(default_factory=list)


class ReferenceRegistryBundle(BaseModel):
    """Top-level versioned registry snapshot containing all tropes and melodic variants."""

    schemaVersion: int = 1
    bundleVersion: str = "1.0.0"
    updatedAt: str = Field(default_factory=_utc_now_iso)
    tropes: Dict[str, TropeRegistryEntry] = Field(default_factory=dict)


def validate_teaching_audio(audio: Optional[TeachingAudioRef]) -> Optional[TeachingAudioRef]:
    if audio is None:
        return None
    url = _validate_safe_audio_ref(audio.audioUrl, "teachingAudio.audioUrl")
    if not url:
        raise ValueError("teachingAudio.audioUrl cannot be empty")
    rel = _validate_safe_audio_ref(audio.relativePath, "teachingAudio.relativePath")
    if audio.durationMs is not None and audio.durationMs <= 0:
        raise ValueError("teachingAudio.durationMs must be positive")
    return TeachingAudioRef(
        audioUrl=url,
        relativePath=rel,
        cantorNameHebrew=_nfc(audio.cantorNameHebrew) if audio.cantorNameHebrew else None,
        durationMs=audio.durationMs,
        labelHebrew=_nfc(audio.labelHebrew) if audio.labelHebrew else None,
    )


def compute_variant_checksum(
    trope_id: str,
    variant_id: str,
    kind: str,
    version: str,
    tonic_f0_hz: float,
    points: List[Dict[str, Any]],
    word_hebrew: Optional[str] = None,
) -> str:
    """Compute a deterministic SHA-256 digest over variant identity and contour geometry."""
    canonical_points = [
        [round(float(pt.get("semitoneRel", 0.0)), 5), bool(pt.get("isVoiced", True))]
        for pt in points
    ]
    payload = {
        "tropeId": trope_id.strip(),
        "variantId": variant_id.strip(),
        "kind": kind,
        "version": version.strip(),
        "tonicF0Hz": round(float(tonic_f0_hz), 4),
        "wordHebrew": _nfc(word_hebrew) if word_hebrew else None,
        "points": canonical_points,
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )
    return hashlib.sha256(encoded).hexdigest()


def validate_variant_template(
    variant: PitchVariantTemplate,
    *,
    verify_checksum: bool = True,
) -> PitchVariantTemplate:
    """Validate pitch contour invariants, NFC Hebrew text, and deterministic checksum."""
    trope_id = variant.tropeId.strip()
    variant_id = variant.variantId.strip()
    version = variant.version.strip()
    if not trope_id or not variant_id or not version:
        raise ValueError("tropeId, variantId, and version must be non-empty")

    label_he = _nfc(variant.labelHebrew)
    label_en = variant.labelEnglish.strip()
    if not label_he or not label_en:
        raise ValueError("labelHebrew and labelEnglish must be non-empty")

    word_he = _nfc(variant.wordHebrew) if variant.wordHebrew else None
    tonic = float(variant.tonicF0Hz)
    if not math.isfinite(tonic) or tonic < 50.0 or tonic > 800.0:
        raise ValueError(f"Invalid tonicF0Hz ({tonic}): expected finite Hz in [50.0, 800.0]")

    if not variant.points:
        raise ValueError(f"Variant {variant_id} has empty pitch points")

    cleaned_points: List[Dict[str, Any]] = []
    voiced_count = 0
    for idx, raw_pt in enumerate(variant.points):
        if not isinstance(raw_pt, dict):
            raise ValueError(f"Variant {variant_id} point[{idx}] must be an object")
        is_voiced = bool(raw_pt.get("isVoiced", True))
        semi = float(raw_pt.get("semitoneRel", 0.0))
        f0_hz = float(raw_pt.get("f0Hz", 0.0) or 0.0)
        ts_ms = float(raw_pt.get("timestampMs", idx * 23) or 0.0)
        conf = float(raw_pt.get("confidence", 0.9 if is_voiced else 0.0) or 0.0)

        if not (math.isfinite(semi) and math.isfinite(f0_hz) and math.isfinite(ts_ms) and math.isfinite(conf)):
            raise ValueError(f"Variant {variant_id} point[{idx}] contains non-finite numeric values")
        if ts_ms < 0.0 or f0_hz < 0.0:
            raise ValueError(f"Variant {variant_id} point[{idx}] has negative timestampMs or f0Hz")
        if is_voiced:
            if semi < -36.0 or semi > 36.0:
                raise ValueError(f"Variant {variant_id} point[{idx}] semitoneRel {semi} out of bounds [-36, 36]")
            voiced_count += 1

        cleaned_points.append(
            {
                "timestampMs": int(round(ts_ms)),
                "f0Hz": round(f0_hz, 3),
                "semitoneRel": round(semi, 5),
                "confidence": round(max(0.0, min(1.0, conf)), 4),
                "isVoiced": is_voiced,
            }
        )

    if voiced_count < MIN_VOICED_FRAMES:
        raise ValueError(
            f"Variant {variant_id} has only {voiced_count} voiced frames (minimum {MIN_VOICED_FRAMES})"
        )

    expected_checksum = compute_variant_checksum(
        trope_id,
        variant_id,
        variant.kind,
        version,
        tonic,
        cleaned_points,
        word_he,
    )
    if verify_checksum and variant.checksum and variant.checksum != expected_checksum:
        raise ValueError(
            f"Checksum mismatch for {trope_id}/{variant_id}: expected {expected_checksum}, got {variant.checksum}"
        )

    teaching_audio = validate_teaching_audio(variant.teachingAudio)

    return PitchVariantTemplate(
        tropeId=trope_id,
        variantId=variant_id,
        labelHebrew=label_he,
        labelEnglish=label_en,
        kind=variant.kind,
        tonicF0Hz=round(tonic, 4),
        points=cleaned_points,
        version=version,
        updatedAt=variant.updatedAt or _utc_now_iso(),
        checksum=variant.checksum or expected_checksum,
        voicedFrameCount=voiced_count,
        wordHebrew=word_he,
        isActive=bool(variant.isActive),
        teachingAudio=teaching_audio,
    )


def validate_bundle(bundle: ReferenceRegistryBundle, *, verify_checksums: bool = True) -> ReferenceRegistryBundle:
    """Validate an entire registry bundle and all trope variant invariants."""
    if bundle.schemaVersion != 1:
        raise ValueError(f"Unsupported registry schemaVersion: {bundle.schemaVersion}")

    validated_tropes: Dict[str, TropeRegistryEntry] = {}
    for trope_key, entry in bundle.tropes.items():
        if entry.tropeId != trope_key:
            raise ValueError(f"Mismatched trope key '{trope_key}' vs tropeId '{entry.tropeId}'")
        name_he = _nfc(entry.nameHebrew)
        name_en = entry.nameEnglish.strip()
        if not name_he or not name_en:
            raise ValueError(f"Trope {trope_key} must have non-empty Hebrew and English names")

        seen_variants: set[str] = set()
        validated_variants: List[PitchVariantTemplate] = []
        for variant in entry.variants:
            if variant.tropeId != trope_key:
                raise ValueError(
                    f"Variant {variant.variantId} has tropeId '{variant.tropeId}', expected '{trope_key}'"
                )
            if variant.variantId in seen_variants:
                raise ValueError(f"Duplicate variantId '{variant.variantId}' under trope '{trope_key}'")
            seen_variants.add(variant.variantId)
            validated_variants.append(
                validate_variant_template(variant, verify_checksum=verify_checksums)
            )

        validated_tropes[trope_key] = TropeRegistryEntry(
            tropeId=trope_key,
            nameHebrew=name_he,
            nameEnglish=name_en,
            teachingAudio=validate_teaching_audio(entry.teachingAudio),
            variants=validated_variants,
        )

    return ReferenceRegistryBundle(
        schemaVersion=bundle.schemaVersion,
        bundleVersion=bundle.bundleVersion.strip() or "1.0.0",
        updatedAt=bundle.updatedAt or _utc_now_iso(),
        tropes=validated_tropes,
    )


def _atomic_write_json(path: Path, payload: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.stem}-",
        suffix=".tmp",
        dir=str(path.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


class ReferenceRegistry:
    """In-memory and disk-backed manager for validated cantillation reference variants."""

    def __init__(
        self,
        bundle: Optional[ReferenceRegistryBundle] = None,
        source_path: Optional[Path] = None,
    ) -> None:
        self.bundle = validate_bundle(bundle or ReferenceRegistryBundle())
        self.source_path = Path(source_path) if source_path is not None else None

    @classmethod
    def load(cls, path: Path | str, *, verify_checksums: bool = True) -> "ReferenceRegistry":
        file_path = Path(path)
        raw = json.loads(file_path.read_text(encoding="utf-8"))
        bundle = ReferenceRegistryBundle(**raw)
        validated = validate_bundle(bundle, verify_checksums=verify_checksums)
        return cls(validated, source_path=file_path)

    def save_atomic(self, path: Optional[Path | str] = None) -> Path:
        target = Path(path) if path is not None else self.source_path
        if target is None:
            raise ValueError("Target registry path is required")
        self.bundle = validate_bundle(self.bundle)
        self.bundle.updatedAt = _utc_now_iso()
        _atomic_write_json(target, self.bundle.model_dump(mode="json"))
        self.source_path = target
        return target

    def upsert_trope(
        self,
        trope_id: str,
        name_hebrew: str,
        name_english: str,
        teaching_audio: Optional[TeachingAudioRef] = None,
    ) -> TropeRegistryEntry:
        clean_id = trope_id.strip()
        existing = self.bundle.tropes.get(clean_id)
        entry = TropeRegistryEntry(
            tropeId=clean_id,
            nameHebrew=_nfc(name_hebrew),
            nameEnglish=name_english.strip(),
            teachingAudio=validate_teaching_audio(
                teaching_audio if teaching_audio is not None else (existing.teachingAudio if existing else None)
            ),
            variants=list(existing.variants) if existing else [],
        )
        self.bundle.tropes[clean_id] = entry
        self.bundle.updatedAt = _utc_now_iso()
        return entry

    def register_variant(
        self,
        trope_id: str,
        variant_id: str,
        label_hebrew: str,
        label_english: str,
        tonic_f0_hz: float,
        points: List[Dict[str, Any]],
        *,
        kind: VariantKind = "single",
        version: str = "1.0.0",
        word_hebrew: Optional[str] = None,
        is_active: bool = True,
        teaching_audio: Optional[TeachingAudioRef] = None,
        replace_existing: bool = True,
    ) -> PitchVariantTemplate:
        clean_trope = trope_id.strip()
        if clean_trope not in self.bundle.tropes:
            raise KeyError(f"Unknown tropeId '{clean_trope}'; register trope metadata first")

        candidate = validate_variant_template(
            PitchVariantTemplate(
                tropeId=clean_trope,
                variantId=variant_id,
                labelHebrew=label_hebrew,
                labelEnglish=label_english,
                kind=kind,
                tonicF0Hz=tonic_f0_hz,
                points=points,
                version=version,
                updatedAt=_utc_now_iso(),
                checksum="",
                wordHebrew=word_hebrew,
                isActive=is_active,
                teachingAudio=teaching_audio,
            ),
            verify_checksum=False,
        )

        entry = self.bundle.tropes[clean_trope]
        existing_idx = next(
            (idx for idx, item in enumerate(entry.variants) if item.variantId == candidate.variantId),
            None,
        )
        if existing_idx is not None:
            if not replace_existing:
                raise ValueError(f"Duplicate variantId '{candidate.variantId}' under trope '{clean_trope}'")
            entry.variants[existing_idx] = candidate
        else:
            entry.variants.append(candidate)

        self.bundle.updatedAt = _utc_now_iso()
        return candidate

    def deactivate_variant(self, trope_id: str, variant_id: str) -> bool:
        entry = self.bundle.tropes.get(trope_id)
        if not entry:
            return False
        for variant in entry.variants:
            if variant.variantId == variant_id:
                variant.isActive = False
                variant.updatedAt = _utc_now_iso()
                self.bundle.updatedAt = _utc_now_iso()
                return True
        return False

    def get_teaching_audio(self, trope_id: str) -> Optional[TeachingAudioRef]:
        entry = self.bundle.tropes.get(trope_id)
        if not entry:
            return None
        if entry.teachingAudio is not None:
            return entry.teachingAudio
        for variant in entry.variants:
            if variant.isActive and variant.teachingAudio is not None:
                return variant.teachingAudio
        return None

    def get_scoring_variants(
        self,
        trope_id: str,
        *,
        word_hebrew: Optional[str] = None,
        active_only: bool = True,
    ) -> List[Dict[str, Any]]:
        """Return mathematical DTW contour templates cleanly separated from playback audio."""
        entry = self.bundle.tropes.get(trope_id)
        if not entry:
            return []
        pool = [v for v in entry.variants if (not active_only or v.isActive)]
        if word_hebrew:
            target_word = _nfc(word_hebrew)
            word_matches = [v for v in pool if v.wordHebrew == target_word]
            if word_matches:
                pool = word_matches
            else:
                general = [v for v in pool if v.wordHebrew is None]
                if general:
                    pool = general
        return [
            {
                "id": variant.variantId,
                "labelHebrew": variant.labelHebrew,
                "labelEnglish": variant.labelEnglish,
                "kind": variant.kind,
                "version": variant.version,
                "tonicF0Hz": variant.tonicF0Hz,
                "points": variant.points,
            }
            for variant in pool
        ]

    def create_snapshot(self, snapshot_dir: Path | str, tag: Optional[str] = None) -> Path:
        self.bundle = validate_bundle(self.bundle)
        snap_root = Path(snapshot_dir)
        stamp = tag or datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        safe_stamp = re.sub(r"[^A-Za-z0-9._-]+", "-", stamp).strip("-") or "snapshot"
        snap_path = snap_root / f"registry-snapshot-{safe_stamp}.json"
        _atomic_write_json(snap_path, self.bundle.model_dump(mode="json"))
        return snap_path

    def rollback_to_snapshot(
        self,
        snapshot_path: Path | str,
        target_path: Optional[Path | str] = None,
    ) -> Path:
        """Validate snapshot strictly before replacing active bundle and registry file."""
        loaded = ReferenceRegistry.load(snapshot_path, verify_checksums=True)
        target = Path(target_path) if target_path is not None else self.source_path
        self.bundle = loaded.bundle
        if target is not None:
            _atomic_write_json(target, self.bundle.model_dump(mode="json"))
            self.source_path = target
            return target
        return Path(snapshot_path)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Ta'amim Reference & Melodic Variant Registry CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init", help="Create an empty validated reference registry")
    p_init.add_argument("--registry", required=True)
    p_init.add_argument("--bundle-version", default="1.0.0")

    p_val = sub.add_parser("validate", help="Validate registry schema and variant checksums")
    p_val.add_argument("--registry", required=True)

    p_list = sub.add_parser("list", help="List tropes and registered melodic variants")
    p_list.add_argument("--registry", required=True)
    p_list.add_argument("--trope")

    p_reg = sub.add_parser("register", help="Register a pitch contour template from JSON")
    p_reg.add_argument("--registry", required=True)
    p_reg.add_argument("--trope", required=True)
    p_reg.add_argument("--name-he", required=True)
    p_reg.add_argument("--name-en", required=True)
    p_reg.add_argument("--variant-id", required=True)
    p_reg.add_argument("--label-he", required=True)
    p_reg.add_argument("--label-en", required=True)
    p_reg.add_argument("--contour-file", required=True)
    p_reg.add_argument("--kind", default="single", choices=("single", "dba", "word_specific", "variation"))
    p_reg.add_argument("--word-he")
    p_reg.add_argument("--version", default="1.0.0")
    p_reg.add_argument("--teaching-audio-url")

    p_snap = sub.add_parser("snapshot", help="Write an atomic versioned snapshot")
    p_snap.add_argument("--registry", required=True)
    p_snap.add_argument("--snapshot-dir", required=True)
    p_snap.add_argument("--tag")

    p_roll = sub.add_parser("rollback", help="Roll back active registry to a validated snapshot")
    p_roll.add_argument("--registry", required=True)
    p_roll.add_argument("--snapshot", required=True)

    p_exp = sub.add_parser("export", help="Export validated registry bundle atomically")
    p_exp.add_argument("--registry", required=True)
    p_exp.add_argument("--output", required=True)

    args = parser.parse_args(argv)

    if args.command == "init":
        reg = ReferenceRegistry(ReferenceRegistryBundle(bundleVersion=args.bundle_version))
        saved = reg.save_atomic(args.registry)
        print(f"Initialized registry: {saved}")
        return 0

    if args.command == "validate":
        reg = ReferenceRegistry.load(args.registry, verify_checksums=True)
        total_variants = sum(len(entry.variants) for entry in reg.bundle.tropes.values())
        print(f"Valid registry: {len(reg.bundle.tropes)} tropes, {total_variants} variants")
        return 0

    if args.command == "list":
        reg = ReferenceRegistry.load(args.registry, verify_checksums=True)
        tropes = [reg.bundle.tropes[args.trope]] if args.trope and args.trope in reg.bundle.tropes else list(reg.bundle.tropes.values())
        summary = [
            {
                "tropeId": t.tropeId,
                "nameEnglish": t.nameEnglish,
                "variantCount": len(t.variants),
                "variants": [
                    {
                        "variantId": v.variantId,
                        "kind": v.kind,
                        "version": v.version,
                        "voicedFrameCount": v.voicedFrameCount,
                        "isActive": v.isActive,
                    }
                    for v in t.variants
                ],
            }
            for t in tropes
        ]
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    if args.command == "register":
        reg_path = Path(args.registry)
        reg = ReferenceRegistry.load(reg_path) if reg_path.is_file() else ReferenceRegistry()
        contour = json.loads(Path(args.contour_file).read_text(encoding="utf-8"))
        teaching_audio = (
            TeachingAudioRef(audioUrl=args.teaching_audio_url)
            if args.teaching_audio_url
            else None
        )
        reg.upsert_trope(args.trope, args.name_he, args.name_en, teaching_audio=teaching_audio)
        variant = reg.register_variant(
            args.trope,
            args.variant_id,
            args.label_he,
            args.label_en,
            float(contour["tonicF0Hz"]),
            contour["points"],
            kind=args.kind,
            version=args.version,
            word_hebrew=args.word_he,
        )
        reg.save_atomic(reg_path)
        print(f"Registered {variant.tropeId}/{variant.variantId} ({variant.voicedFrameCount} voiced frames)")
        return 0

    if args.command == "snapshot":
        reg = ReferenceRegistry.load(args.registry, verify_checksums=True)
        snap_path = reg.create_snapshot(args.snapshot_dir, tag=args.tag)
        print(f"Created snapshot: {snap_path}")
        return 0

    if args.command == "rollback":
        reg = ReferenceRegistry.load(args.registry, verify_checksums=True)
        restored = reg.rollback_to_snapshot(args.snapshot, target_path=args.registry)
        print(f"Rolled back registry {restored} from {args.snapshot}")
        return 0

    if args.command == "export":
        reg = ReferenceRegistry.load(args.registry, verify_checksums=True)
        saved = reg.save_atomic(args.output)
        print(f"Exported registry to: {saved}")
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
