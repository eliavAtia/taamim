import asyncio
import json
from pathlib import Path
import unicodedata

import numpy as np
import pytest

from dsp.reference_registry import (
    PitchVariantTemplate,
    ReferenceRegistry,
    ReferenceRegistryBundle,
    TeachingAudioRef,
    compute_variant_checksum,
    main as registry_cli,
    validate_variant_template,
)
from main import app


def _make_points(semitones, tonic=150.0):
    return [
        {
            "timestampMs": idx * 23,
            "f0Hz": float(tonic * (2.0 ** (float(st) / 12.0))),
            "semitoneRel": float(st),
            "confidence": 0.95,
            "isVoiced": True,
        }
        for idx, st in enumerate(semitones)
    ]


MELODY_A = _make_points(
    np.interp(np.linspace(0.0, 1.0, 28), [0.0, 0.3, 0.65, 1.0], [0.0, 2.5, 4.0, -1.5])
)
MELODY_B = _make_points(
    np.interp(np.linspace(0.0, 1.0, 28), [0.0, 0.3, 0.65, 1.0], [0.0, -1.5, 3.0, 0.5])
)


async def _asgi_request(method: str, path: str, payload=None):
    body = json.dumps(payload).encode("utf-8") if payload is not None else b""
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": [(b"host", b"127.0.0.1"), (b"content-type", b"application/json")],
        "client": ("127.0.0.1", 0),
        "server": ("127.0.0.1", 8000),
    }
    sent_body = False
    status = 500
    chunks = []

    async def receive():
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        nonlocal status
        if message["type"] == "http.response.start":
            status = message["status"]
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await app(scope, receive, send)
    raw = b"".join(chunks)
    return status, json.loads(raw.decode("utf-8")) if raw else {}


def test_registry_validates_nfc_checksum_and_separates_teaching_audio(tmp_path: Path):
    nfd_name = unicodedata.normalize("NFD", "זָקֵף קָטוֹן")
    reg = ReferenceRegistry()
    reg.upsert_trope(
        "seed-taam-zaqef-qaton",
        nfd_name,
        "Zakef Katon",
        teaching_audio=TeachingAudioRef(
            audioUrl="/audio/reference-recordings/taam-sound-zaqef-katon/file",
            relativePath="storage/reference-audio/zaqef-katon.ogg",
            cantorNameHebrew=unicodedata.normalize("NFD", "החזן דוד"),
            durationMs=1850,
            labelHebrew="דוגמה קלאסית",
        ),
    )
    variant = reg.register_variant(
        "seed-taam-zaqef-qaton",
        "zk-canonical",
        unicodedata.normalize("NFD", "נוסח מרוקאי ראשי"),
        "Primary Moroccan Pattern",
        150.0,
        MELODY_A,
        kind="dba",
        version="2.0.0",
    )

    assert variant.voicedFrameCount == len(MELODY_A)
    assert unicodedata.is_normalized("NFC", variant.labelHebrew)
    assert len(variant.checksum) == 64

    registry_file = tmp_path / "registry.json"
    reg.save_atomic(registry_file)
    reloaded = ReferenceRegistry.load(registry_file, verify_checksums=True)

    teaching = reloaded.get_teaching_audio("seed-taam-zaqef-qaton")
    assert teaching is not None
    assert teaching.audioUrl == "/audio/reference-recordings/taam-sound-zaqef-katon/file"
    assert unicodedata.is_normalized("NFC", teaching.cantorNameHebrew)

    scoring_variants = reloaded.get_scoring_variants("seed-taam-zaqef-qaton")
    assert len(scoring_variants) == 1
    assert scoring_variants[0]["id"] == "zk-canonical"
    assert "teachingAudio" not in scoring_variants[0]


def test_registry_rejects_corrupt_invalid_and_private_m4a_inputs(tmp_path: Path):
    reg = ReferenceRegistry()
    reg.upsert_trope("seed-taam-talsha", "תלשא", "Talsha")

    # Reject too few voiced frames (< 15)
    with pytest.raises(ValueError, match="voiced frames"):
        reg.register_variant(
            "seed-taam-talsha",
            "short-bad",
            "קצר",
            "Short",
            150.0,
            MELODY_A[:14],
        )

    # Reject NaN / extreme semitones / invalid tonic Hz
    nan_pts = [dict(pt) for pt in MELODY_A]
    nan_pts[3]["semitoneRel"] = float("nan")
    with pytest.raises(ValueError, match="non-finite"):
        reg.register_variant("seed-taam-talsha", "nan-bad", "לא תקין", "NaN", 150.0, nan_pts)

    extreme_pts = [dict(pt) for pt in MELODY_A]
    extreme_pts[5]["semitoneRel"] = 48.0
    with pytest.raises(ValueError, match="out of bounds"):
        reg.register_variant("seed-taam-talsha", "extreme-bad", "חריג", "Extreme", 150.0, extreme_pts)

    with pytest.raises(ValueError, match="tonicF0Hz"):
        reg.register_variant("seed-taam-talsha", "tonic-bad", "טוניקה", "Bad Tonic", 25.0, MELODY_A)

    # Reject private .m4a or dba_dataset paths in teachingAudio
    with pytest.raises(ValueError, match="private .m4a"):
        reg.upsert_trope(
            "seed-taam-talsha",
            "תלשא",
            "Talsha",
            teaching_audio=TeachingAudioRef(audioUrl="experiments/dba_dataset/private_take.m4a"),
        )

    # Reject duplicate variantIds in loaded bundle
    valid = validate_variant_template(
        PitchVariantTemplate(
            tropeId="seed-taam-talsha",
            variantId="dup-id",
            labelHebrew="א",
            labelEnglish="A",
            tonicF0Hz=150.0,
            points=MELODY_A,
        ),
        verify_checksum=False,
    )
    dup_file = tmp_path / "dup.json"
    bundle = ReferenceRegistryBundle()
    bundle_dict = bundle.model_dump(mode="json")
    bundle_dict["tropes"]["seed-taam-talsha"] = {
        "tropeId": "seed-taam-talsha",
        "nameHebrew": "תלשא",
        "nameEnglish": "Talsha",
        "variants": [valid.model_dump(mode="json"), valid.model_dump(mode="json")],
    }
    dup_file.write_text(json.dumps(bundle_dict), encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate variantId"):
        ReferenceRegistry.load(dup_file)

    # Detect checksum tamper
    tamper_file = tmp_path / "tamper.json"
    bundle_dict["tropes"]["seed-taam-talsha"]["variants"] = [valid.model_dump(mode="json")]
    bundle_dict["tropes"]["seed-taam-talsha"]["variants"][0]["points"][0]["semitoneRel"] = 9.0
    tamper_file.write_text(json.dumps(bundle_dict), encoding="utf-8")
    with pytest.raises(ValueError, match="Checksum mismatch"):
        ReferenceRegistry.load(tamper_file, verify_checksums=True)


def test_registry_multi_variant_word_filter_deactivation_and_snapshot_rollback(tmp_path: Path):
    reg_path = tmp_path / "active-registry.json"
    snap_dir = tmp_path / "snapshots"

    reg = ReferenceRegistry()
    reg.upsert_trope("seed-taam-revia", "רביע", "Revia")
    reg.register_variant(
        "seed-taam-revia",
        "revia-main",
        "נוסח כללי",
        "General",
        150.0,
        MELODY_A,
        kind="dba",
        version="1.0.0",
    )
    reg.register_variant(
        "seed-taam-revia",
        "revia-word-bereshit",
        "מילת בראשית",
        "Word Bereshit",
        150.0,
        MELODY_B,
        kind="word_specific",
        word_hebrew=unicodedata.normalize("NFD", "הָאָרֶץ"),
        version="1.0.0",
    )
    reg.save_atomic(reg_path)
    snap_v1 = reg.create_snapshot(snap_dir, tag="v1")

    assert [v["id"] for v in reg.get_scoring_variants("seed-taam-revia")] == [
        "revia-main",
        "revia-word-bereshit",
    ]
    assert [v["id"] for v in reg.get_scoring_variants("seed-taam-revia", word_hebrew="הָאָרֶץ")] == [
        "revia-word-bereshit"
    ]

    # Modify active registry, deactivate one variant, save
    reg.deactivate_variant("seed-taam-revia", "revia-main")
    reg.save_atomic(reg_path)
    assert [v["id"] for v in reg.get_scoring_variants("seed-taam-revia")] == ["revia-word-bereshit"]

    # Corrupt snapshot rollback MUST fail without overwriting active registry
    bad_snap = tmp_path / "bad-snap.json"
    bad_snap.write_text("{not valid json", encoding="utf-8")
    with pytest.raises(ValueError):
        reg.rollback_to_snapshot(bad_snap, target_path=reg_path)
    assert [v["id"] for v in ReferenceRegistry.load(reg_path).get_scoring_variants("seed-taam-revia")] == [
        "revia-word-bereshit"
    ]

    # Valid rollback restores v1 state atomically
    reg.rollback_to_snapshot(snap_v1, target_path=reg_path)
    restored = ReferenceRegistry.load(reg_path)
    assert [v["id"] for v in restored.get_scoring_variants("seed-taam-revia")] == [
        "revia-main",
        "revia-word-bereshit",
    ]


def test_registry_cli_lifecycle_and_fastapi_trope_lookup(tmp_path: Path, capsys):
    reg_file = tmp_path / "cli-registry.json"
    snap_dir = tmp_path / "cli-snaps"
    contour_1 = tmp_path / "v1.json"
    contour_2 = tmp_path / "v2.json"
    contour_1.write_text(json.dumps({"tonicF0Hz": 150.0, "points": MELODY_A}), encoding="utf-8")
    contour_2.write_text(json.dumps({"tonicF0Hz": 150.0, "points": MELODY_B}), encoding="utf-8")

    assert registry_cli(["init", "--registry", str(reg_file), "--bundle-version", "2.1.0"]) == 0
    assert registry_cli([
        "register",
        "--registry", str(reg_file),
        "--trope", "seed-taam-sof-pasuk",
        "--name-he", "סוף פסוק",
        "--name-en", "Sof Pasuk",
        "--variant-id", "sp-v1",
        "--label-he", "סיום רגיל",
        "--label-en", "Standard",
        "--contour-file", str(contour_1),
        "--kind", "single",
        "--teaching-audio-url", "/audio/reference-recordings/taam-sound-sof-pasuk/file",
    ]) == 0
    assert registry_cli([
        "register",
        "--registry", str(reg_file),
        "--trope", "seed-taam-sof-pasuk",
        "--name-he", "סוף פסוק",
        "--name-en", "Sof Pasuk",
        "--variant-id", "sp-v2",
        "--label-he", "וריאנט חלופי",
        "--label-en", "Alternate Variation",
        "--contour-file", str(contour_2),
        "--kind", "variation",
    ]) == 0
    assert registry_cli(["validate", "--registry", str(reg_file)]) == 0
    assert registry_cli(["snapshot", "--registry", str(reg_file), "--snapshot-dir", str(snap_dir), "--tag", "release"]) == 0
    capsys.readouterr()

    assert registry_cli(["list", "--registry", str(reg_file), "--trope", "seed-taam-sof-pasuk"]) == 0
    listed = json.loads(capsys.readouterr().out)
    assert listed[0]["variantCount"] == 2

    # Wire loaded registry into FastAPI app.state and test live endpoints
    prev_registry = getattr(app.state, "reference_registry", None)
    app.state.reference_registry = ReferenceRegistry.load(reg_file)
    try:
        ref_status, ref_payload = asyncio.run(_asgi_request("GET", "/api/v1/references/seed-taam-sof-pasuk"))
        assert ref_status == 200
        assert ref_payload["bundleVersion"] == "2.1.0"
        assert len(ref_payload["variants"]) == 2
        assert ref_payload["teachingAudio"]["audioUrl"] == "/audio/reference-recordings/taam-sound-sof-pasuk/file"

        miss_status, _ = asyncio.run(_asgi_request("GET", "/api/v1/references/unknown-trope"))
        assert miss_status == 404

        score_status, score_payload = asyncio.run(
            _asgi_request(
                "POST",
                "/api/v1/score-attempt",
                {
                    "tropeId": "seed-taam-sof-pasuk",
                    "userContour": {"tonicF0Hz": 240.0, "points": _make_points(
                        np.interp(np.linspace(0.0, 1.0, 28), [0.0, 0.3, 0.65, 1.0], [0.0, -1.5, 3.0, 0.5]),
                        tonic=240.0,
                    )},
                },
            )
        )
        assert score_status == 200
        assert score_payload["accuracyScore"] == 100.0
        assert score_payload["feedbackTier"] == "excellent"
        assert score_payload["matchedVariantId"] == "sp-v2"
        assert score_payload["matchedVariantIndex"] == 1
    finally:
        app.state.reference_registry = prev_registry
