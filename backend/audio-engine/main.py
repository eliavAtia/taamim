import os
import shutil
import tempfile
import logging
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Dict, Any, Literal, Optional

from dsp.pitch_extractor import extract_pitch_contour
from dsp.dtw_matcher import match_pitch_contours, match_pitch_against_variants
from dsp.reference_registry import ReferenceRegistry

logger = logging.getLogger(__name__)

app = FastAPI(
    title="Ta'amim Audio DSP Engine",
    description="Moroccan Cantillation Pitch Extraction & DTW Scoring Microservice",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ScoreAttemptPayload(BaseModel):
    userContour: Dict[str, Any]
    referenceContour: Any = None  # Single JSONB contour/points, {"variants": [...]}, or list of variants
    referenceContours: Optional[List[Any]] = None
    referenceTonicF0: Optional[float] = None
    tropeId: Optional[str] = None
    wordHebrew: Optional[str] = None
    challengeMode: Optional[Literal["guided", "free_word"]] = None


def _get_reference_registry() -> Optional[ReferenceRegistry]:
    state_registry = getattr(app.state, "reference_registry", None)
    if state_registry is not None:
        return state_registry

    env_path = os.environ.get("TAAMIM_REFERENCE_REGISTRY", "").strip()
    if env_path and os.path.isfile(env_path):
        loaded = ReferenceRegistry.load(env_path, verify_checksums=True)
        app.state.reference_registry = loaded
        return loaded
    return None


def _normalize_variant_entry(
    entry: Any,
    default_tonic: Optional[float],
) -> Optional[Dict[str, Any]]:
    if isinstance(entry, dict):
        points = entry.get("points") or []
        if not points:
            return None
        return {
            "points": points,
            "tonicF0Hz": entry.get("tonicF0Hz") or entry.get("referenceTonicF0") or default_tonic,
            "id": entry.get("id") or entry.get("variantId") or entry.get("segmentId"),
        }
    if isinstance(entry, list) and entry:
        return {"points": entry, "tonicF0Hz": default_tonic, "id": None}
    return None


def _extract_reference_variants(
    reference_contour: Any,
    reference_contours: Optional[List[Any]],
    default_tonic: Optional[float],
) -> List[Dict[str, Any]]:
    raw_entries: List[Any] = []
    inherited_tonic = default_tonic

    if reference_contours:
        raw_entries = list(reference_contours)
    elif isinstance(reference_contour, dict):
        inherited_tonic = reference_contour.get("tonicF0Hz") or default_tonic
        if isinstance(reference_contour.get("variants"), list):
            raw_entries = list(reference_contour["variants"])
        else:
            raw_entries = [reference_contour]
    elif isinstance(reference_contour, list) and reference_contour:
        first = reference_contour[0]
        if isinstance(first, dict) and "points" in first:
            raw_entries = list(reference_contour)
        elif isinstance(first, list):
            raw_entries = list(reference_contour)
        else:
            raw_entries = [reference_contour]

    variants: List[Dict[str, Any]] = []
    for entry in raw_entries:
        normalized = _normalize_variant_entry(entry, inherited_tonic)
        if normalized is not None:
            variants.append(normalized)
    return variants


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "taamim-audio-engine",
        "dsp": "librosa-pYIN-fastdtw",
    }


@app.get("/api/v1/references/{trope_id}")
def get_trope_references(trope_id: str):
    """Returns decoupled teaching playback metadata and registered pitch variant summaries."""
    registry = _get_reference_registry()
    if registry is None or trope_id not in registry.bundle.tropes:
        raise HTTPException(status_code=404, detail=f"No registered references for trope '{trope_id}'")

    entry = registry.bundle.tropes[trope_id]
    teaching = registry.get_teaching_audio(trope_id)
    return {
        "tropeId": entry.tropeId,
        "nameHebrew": entry.nameHebrew,
        "nameEnglish": entry.nameEnglish,
        "bundleVersion": registry.bundle.bundleVersion,
        "teachingAudio": teaching.model_dump(mode="json") if teaching else None,
        "variants": [
            {
                "variantId": v.variantId,
                "labelHebrew": v.labelHebrew,
                "labelEnglish": v.labelEnglish,
                "kind": v.kind,
                "version": v.version,
                "wordHebrew": v.wordHebrew,
                "tonicF0Hz": v.tonicF0Hz,
                "voicedFrameCount": v.voicedFrameCount,
                "checksum": v.checksum,
                "isActive": v.isActive,
            }
            for v in entry.variants
        ],
    }


@app.post("/api/v1/extract-pitch")
async def extract_pitch(file: UploadFile = File(...)):
    """
    Extracts F0 pitch contour, tonic baseline, and relative semitones from an uploaded audio file.
    """
    suffix = os.path.splitext(file.filename)[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        shutil.copyfileobj(file.file, tmp)
        tmp_path = tmp.name

    try:
        contour_data = extract_pitch_contour(tmp_path)
        return contour_data
    except Exception as e:
        logger.exception("Failed to extract pitch from uploaded audio")
        raise HTTPException(status_code=500, detail=f"Audio processing error: {str(e)}")
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


@app.post("/api/v1/score-attempt")
def score_attempt(payload: ScoreAttemptPayload):
    """
    Compares user pitch contour with one or more Cantor reference variants via DTW
    and returns Moroccan cantillation accuracy and Hebrew pedagogical feedback.
    """
    user_points = payload.userContour.get("points", [])
    mode = payload.challengeMode or "guided"
    variants = _extract_reference_variants(
        payload.referenceContour,
        payload.referenceContours,
        payload.referenceTonicF0,
    )

    if payload.tropeId:
        registry = _get_reference_registry()
        if registry is not None:
            if not variants:
                variants = registry.get_scoring_variants(
                    payload.tropeId,
                    word_hebrew=None if mode == "free_word" else payload.wordHebrew,
                )
            elif mode == "free_word":
                seen_ids = {str(v["id"]) for v in variants if v.get("id") is not None}
                for reg_variant in registry.get_scoring_variants(payload.tropeId, word_hebrew=None):
                    reg_id = reg_variant.get("id")
                    if reg_id is None or str(reg_id) not in seen_ids:
                        variants.append(reg_variant)
                        if reg_id is not None:
                            seen_ids.add(str(reg_id))

    if not user_points or not variants:
        raise HTTPException(status_code=400, detail="Invalid user or reference contour data")

    user_tonic = payload.userContour.get("tonicF0Hz")
    if len(variants) == 1:
        single = variants[0]
        result = match_pitch_contours(
            user_points,
            single["points"],
            user_tonic_f0=user_tonic,
            reference_tonic_f0=single["tonicF0Hz"],
            challenge_mode=mode,
            trope_id=payload.tropeId,
        )
        if single["id"] is not None:
            result["matchedVariantId"] = str(single["id"])
        return result

    return match_pitch_against_variants(
        user_points,
        variants,
        user_tonic_f0=user_tonic,
        default_reference_tonic_f0=payload.referenceTonicF0,
        challenge_mode=mode,
        trope_id=payload.tropeId,
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
