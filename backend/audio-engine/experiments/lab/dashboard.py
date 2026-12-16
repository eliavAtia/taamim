"""Loopback-only inspection of archived and local audio recordings."""

import argparse
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from dsp.pitch_extractor import extract_pitch_contour
from experiments.dba.benchmark import Reference
from experiments.dba.common import OUTPUT, read_json, valid_segments
from experiments.phase3.freeze import frozen_references, load_frozen
from .common import FROZEN, LAB, LOCAL_AUDIO, PHASE1, local_file
from .compare import CONFIGS, comparison, coverage_view
from .references import Catalog, PreparedCache, contour_digest


HERE = Path(__file__).resolve().parent
TROPE_NAMES = {"seed-taam-shnei-gerishin": "שני גרישין", "seed-taam-zaqef-qaton": "זקף קטון", "seed-taam-talsha": "תלשא",
               "seed-taam-sof-pasuk": "סוף פסוק", "seed-taam-revia": "רביע"}
AUDIO_EXTENSIONS = {".wav", ".m4a", ".ogg", ".mp3"}


class Dashboard:
    def __init__(self, dataset=PHASE1, frozen_path=FROZEN, audio_root=LOCAL_AUDIO, catalog_root=LAB / "references",
                 independent_dir=OUTPUT / "phase3" / "independent",
                 exclusion_path=OUTPUT / "phase5_same_word" / "excluded_corrupted_takes.json"):
        self.dataset = dataset
        self.independent_dir = independent_dir
        self.audio_root = audio_root
        self.catalog = Catalog(catalog_root)
        exclusion_file = Path(exclusion_path) if exclusion_path is not None else None
        self.excluded_ids = (
            {item["segmentId"] for item in read_json(exclusion_file).get("confirmedCorruptedExclude", [])}
            if exclusion_file is not None and exclusion_file.is_file()
            else set()
        )
        frozen = load_frozen(frozen_path, verify_sources=False)
        self.configs = {name: frozen["configurations"][name] for name in CONFIGS}
        self.refs = frozen_references(frozen)
        self.tropes = frozen["tropeIds"]
        report = read_json(dataset / "segmentation.json")
        self.train = {item["segmentId"]: {**item, "dataset": "owner-split", "label": "valid", "category": item.get("partition")}
                      for item in valid_segments(report, "train") if item["segmentId"] not in self.excluded_ids}
        self.owner_samples = {**self.train, **{item["segmentId"]: {**item, "dataset": "owner-split", "label": "valid", "category": item.get("partition")}
                                                for item in valid_segments(report, "test") if item["segmentId"] not in self.excluded_ids}}
        self.independent_samples = {}
        ind_seg_path = independent_dir / "independent-segmentation.json"
        if ind_seg_path.is_file():
            ind_report = read_json(ind_seg_path)
            if ind_report.get("status") in ("ready", "ready_partial"):
                for source in ind_report.get("sources", []):
                    for item in source.get("segments", []):
                        sid = item.get("segmentId")
                        if item.get("category") is not None and item.get("contour") is not None and sid not in self.excluded_ids:
                            self.independent_samples[sid] = {
                                **item,
                                "dataset": "independent",
                                "partition": f"independent-{item['label']}",
                            }
        self.samples = {**self.owner_samples, **self.independent_samples}
        self.cache = PreparedCache()
        self.digests = {method: {trope: contour_digest(ref) for trope, ref in values.items()} for method, values in self.refs.items()}
        cases_path = OUTPUT / "phase3" / "results.json"
        self.cases = []
        if cases_path.is_file():
            results = read_json(cases_path)["exploratory"]
            for config in CONFIGS:
                if config not in results:
                    continue
                for item in results[config]["scoreRows"]:
                    correct = item["actualTropeId"] == item["targetTropeId"]
                    if item["passed"] != correct and item["segmentId"] in self.owner_samples:
                        self.cases.append({**item, "configuration": config, "type": "rejected" if correct else "accepted",
                                           "dataset": "owner-split", "category": self.owner_samples[item["segmentId"]].get("partition")})
        ind_bench_path = independent_dir / "benchmark.json"
        if ind_bench_path.is_file() and self.independent_samples:
            ind_bench = read_json(ind_bench_path)
            for item in ind_bench.get("rows", []):
                if item.get("segmentId") not in self.independent_samples:
                    continue
                role = item.get("role")
                if role == "valid_expected" and not item["passed"]:
                    self.cases.append({**item, "type": "rejected", "dataset": "independent"})
                elif role in ("human_invalid", "wrong_trope") and item["passed"]:
                    self.cases.append({**item, "type": "accepted", "dataset": "independent"})

    def local(self):
        if not self.audio_root.is_dir():
            return {}
        return {f"local:{p.name}": local_file(self.audio_root, p.name) for p in sorted(self.audio_root.iterdir())
                if p.is_file() and p.suffix.lower() in AUDIO_EXTENSIONS and p.resolve().is_relative_to(self.audio_root.resolve())}

    def catalog_rows(self, trope):
        rows = {}
        for strategy in ("single", "dba"):
            try:
                bundle = self.catalog.load(trope, strategy)
            except FileNotFoundError:
                continue
            rows[f"catalog:{strategy}"] = bundle
        return rows

    def library(self):
        return {"tropes": [{"id": key, "name": TROPE_NAMES.get(key, key)} for key in self.tropes],
                "attempts": [{"id": k, "name": k, "trope": v["tropeId"], "partition": v["partition"],
                              "dataset": v.get("dataset", "owner-split"), "label": v.get("label", "valid"),
                              "category": v.get("category"), "ordinal": v.get("expectedOrdinal"),
                              "durationMs": round(v["durationSeconds"] * 1000)} for k, v in self.samples.items()]
                + [{"id": k, "name": v.name, "trope": None, "partition": "local",
                    "dataset": "local", "label": "local", "category": None, "ordinal": None}
                   for k, v in self.local().items()],
                "references": {trope: [{"id": "frozen", "name": "ייחוסים מוקפאים"}]
                               + [{"id": k, "name": f"גרסה מקומית {v['version']} ({v['strategy']})"}
                                  for k, v in self.catalog_rows(trope).items()]
                               + [{"id": k, "name": f"הקלטת אימון {k}"} for k, v in self.train.items() if v["tropeId"] == trope]
                               for trope in self.tropes}, "cases": self.cases}

    def attempt_audio(self, key):
        if key in self.excluded_ids:
            raise ValueError("ההקלטה המבוקשת אינה בספרייה המקומית")
        if key in self.independent_samples:
            return local_file(self.independent_dir / "wav", f"{key}.wav")
        if key in self.samples:
            return local_file(self.dataset / "wav", f"{key}.wav")
        if key in self.local():
            return self.local()[key]
        raise ValueError("ההקלטה המבוקשת אינה בספרייה המקומית")

    def reference_audio(self, trope, selected):
        if selected in self.train and self.train[selected]["tropeId"] == trope:
            return self.attempt_audio(selected)
        if selected.startswith("catalog:"):
            entry = self.catalog_rows(trope).get(selected)
            if entry and entry["teachingAudio"]:
                return local_file(self.audio_root, entry["teachingAudio"])
        single = self.refs["single"][trope]
        if single.id in self.train:
            return self.attempt_audio(single.id)
        if single.id == "taam-sound-sof-pasuk":
            return local_file(HERE.parents[2] / "api" / "storage" / "reference-audio", "sof-pasuk.ogg")
        raise ValueError("אין אודיו לימודי מקושר לייחוס הזה")

    def analyze(self, trope, attempt, selected):
        if trope not in self.tropes:
            raise ValueError("בחרו טעם מהספרייה")
        target = {method: group[trope] for method, group in self.refs.items()}
        digests = {method: group[trope] for method, group in self.digests.items()}
        if selected.startswith("catalog:"):
            entry = self.catalog_rows(trope).get(selected)
            if entry is None:
                raise ValueError("גרסת הייחוס הנבחרת חסרה")
            target[entry["strategy"]] = Reference(**entry["reference"])
            digests[entry["strategy"]] = entry["digest"]
        elif selected != "frozen":
            if selected not in self.train or self.train[selected]["tropeId"] != trope:
                raise ValueError("הייחוס הנבחר אינו שייך לטעם")
            data = self.train[selected]["contour"]
            target["single"] = Reference(selected, data["points"], data["tonicF0Hz"])
            digests["single"] = contour_digest(target["single"])
        contour = self.samples[attempt]["contour"] if attempt in self.samples else extract_pitch_contour(str(self.attempt_audio(attempt)))
        scores, evidence = comparison(contour, target, self.configs, self.cache, digests)
        views = {key: {"features": values, "coverage": coverage_view(obs.alignment, shape, support),
                       "referencePoints": target[key].points, "tonicHz": target[key].tonic}
                 for key, (obs, values, support, shape) in evidence.items()}
        return {"trope": trope, "attempt": attempt, "reference": selected, "attemptContour": contour,
                "scores": scores, "views": views, "referenceAudioAvailable": self.has_reference_audio(trope, selected)}

    def has_reference_audio(self, trope, selected):
        try:
            self.reference_audio(trope, selected)
            return True
        except ValueError:
            return False


def create_app(data=None):
    app = FastAPI(title="Taamim Audio Lab", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    lab = data if data is not None else Dashboard()

    @app.get("/")
    def index():
        return FileResponse(HERE / "static" / "index.html")

    @app.get("/style.css")
    def css():
        return FileResponse(HERE / "static" / "style.css")

    @app.get("/lab.js")
    def js():
        return FileResponse(HERE / "static" / "lab.js", media_type="text/javascript")

    @app.get("/api/library")
    def library():
        return lab.library()

    @app.get("/api/analysis")
    def analysis(trope: str, attempt: str, reference: str = "frozen"):
        try:
            return lab.analyze(trope, attempt, reference)
        except (ValueError, OSError) as error:
            raise HTTPException(status_code=422, detail=str(error)) from error

    @app.get("/audio/attempt")
    def attempt_audio(attempt: str):
        try:
            return FileResponse(lab.attempt_audio(attempt))
        except (ValueError, OSError) as error:
            raise HTTPException(status_code=404, detail=str(error)) from error

    @app.get("/audio/reference")
    def reference_audio(trope: str, reference: str = "frozen"):
        try:
            return FileResponse(lab.reference_audio(trope, reference))
        except (KeyError, ValueError, OSError) as error:
            raise HTTPException(status_code=404, detail="אודיו ייחוס אינו זמין") from error

    return app


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    import uvicorn
    uvicorn.run(create_app(), host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
