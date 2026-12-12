import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import joblib
from fastapi.testclient import TestClient

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
if str(AI_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_ROOT))

from app.main import app, create_app  # noqa: E402
from app.services.operational_risk_flags_v3b import FLAG_ORDER, FLAG_VERSION  # noqa: E402
from app.services.opportunity_scoring_service import (  # noqa: E402
    ModelNotLoadedError,
    OpportunityScoringService,
    compute_file_sha256,
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
    scoring_service_v3b,
)

EXPECTED_V3B_SHA256 = "8e4274114bc50cc9e80c95fd1f8a4ad4d5a71e823a17befa40371da59f0dc56c"

BASELINE_SAFE = {
    "candidate_id": "baseline-cmp-001",
    "weight_utilization_ratio": 0.68,
    "volume_utilization_ratio": 0.64,
    "turnaround_time_hours": 6.0,
    "pickup_to_departure_buffer_hours": 2.0,
    "estimated_return_duration_hours": 10.0,
    "delivery_deadline_slack_hours": 12.0,
    "has_vehicle_preference": 1,
    "vehicle_inspection_status": "fit",
}

MULTI_RISK_CAND = {
    "candidate_id": "multi-risk-001",
    "weight_utilization_ratio": 0.98,
    "volume_utilization_ratio": 0.10,
    "turnaround_time_hours": 60.0,
    "pickup_to_departure_buffer_hours": 2.0,
    "estimated_return_duration_hours": 25.0,
    "delivery_deadline_slack_hours": 0.3,
    "has_vehicle_preference": 1,
    "vehicle_inspection_status": "needs_attention",
}


class OpportunitiesV3BFastApiTest(unittest.TestCase):
    def setUp(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        for svc in (scoring_service, scoring_service_v2, scoring_service_v3, scoring_service_v3b):
            svc.reset(models_dir=models_dir)
            svc.load_artifacts()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        for svc in (scoring_service, scoring_service_v2, scoring_service_v3, scoring_service_v3b):
            svc.reset(models_dir=models_dir)
            svc.load_artifacts()

    def test_v3b_model_loading_integrity_and_v3a_v3b_isolation(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        v3b_model = models_dir / "opportunity_model_v3b.joblib"
        v3b_meta_path = models_dir / "model_metadata_v3b.json"
        v3a_model = models_dir / "opportunity_model_v3.joblib"
        v3a_meta_path = models_dir / "model_metadata_v3.json"

        v3b_meta = json.loads(v3b_meta_path.read_text(encoding="utf-8"))
        v3a_meta = json.loads(v3a_meta_path.read_text(encoding="utf-8"))

        self.assertEqual(compute_file_sha256(v3b_model), EXPECTED_V3B_SHA256)
        self.assertEqual(v3b_meta["recommended_model_sha256"], EXPECTED_V3B_SHA256)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)

            # 1. Wrong SHA-256 rejected
            shutil.copyfile(v3b_model, tmp / "opportunity_model_v3b.joblib")
            bad_hash_meta = {**v3b_meta, "recommended_model_sha256": "0" * 64}
            (tmp / "model_metadata_v3b.json").write_text(json.dumps(bad_hash_meta), encoding="utf-8")
            svc_bad_hash = OpportunityScoringService(
                models_dir=tmp, metadata_filename="model_metadata_v3b.json", enable_risk_flags=True
            )
            with self.assertRaises(ModelNotLoadedError) as ctx:
                svc_bad_hash.load_artifacts()
            self.assertIn("SHA-256 mismatch", str(ctx.exception))

            # 2. V3A artifact cannot be loaded as V3B (even with matching SHA-256)
            shutil.copyfile(v3a_model, tmp / "opportunity_model_v3b.joblib")
            v3b_with_v3a_hash = {
                **v3b_meta,
                "recommended_model_sha256": compute_file_sha256(v3a_model),
            }
            (tmp / "model_metadata_v3b.json").write_text(json.dumps(v3b_with_v3a_hash), encoding="utf-8")
            svc_swap_a2b = OpportunityScoringService(
                models_dir=tmp, metadata_filename="model_metadata_v3b.json", enable_risk_flags=True
            )
            with self.assertRaises(ModelNotLoadedError) as ctx_a2b:
                svc_swap_a2b.load_artifacts()
            self.assertIn("DerivedOpportunityFeaturesV3B", str(ctx_a2b.exception))

            # 3. V3B artifact cannot be loaded as V3A (even with matching SHA-256)
            shutil.copyfile(v3b_model, tmp / "opportunity_model_v3.joblib")
            v3a_with_v3b_hash = {
                **v3a_meta,
                "recommended_model_sha256": compute_file_sha256(v3b_model),
            }
            (tmp / "model_metadata_v3.json").write_text(json.dumps(v3a_with_v3b_hash), encoding="utf-8")
            svc_swap_b2a = OpportunityScoringService(
                models_dir=tmp, metadata_filename="model_metadata_v3.json"
            )
            with self.assertRaises(ModelNotLoadedError) as ctx_b2a:
                svc_swap_b2a.load_artifacts()
            self.assertIn("DerivedOpportunityFeaturesV3", str(ctx_b2a.exception))

            # 4. Invalid V3B pipeline structure (e.g. isotonic method) rejected even with matching checksum
            bad_pipe = joblib.load(v3b_model)
            bad_pipe.named_steps["classifier"].method = "isotonic"
            bad_pipe_path = tmp / "opportunity_model_v3b.joblib"
            joblib.dump(bad_pipe, bad_pipe_path)
            bad_struct_meta = {**v3b_meta, "recommended_model_sha256": compute_file_sha256(bad_pipe_path)}
            (tmp / "model_metadata_v3b.json").write_text(json.dumps(bad_struct_meta), encoding="utf-8")
            svc_bad_struct = OpportunityScoringService(
                models_dir=tmp, metadata_filename="model_metadata_v3b.json", enable_risk_flags=True
            )
            with self.assertRaises(ModelNotLoadedError) as ctx_struct:
                svc_bad_struct.load_artifacts()
            self.assertIn("sigmoid", str(ctx_struct.exception))

            # 5. Incompatible target_semantics in metadata rejected
            shutil.copyfile(v3b_model, tmp / "opportunity_model_v3b.joblib")
            bad_sem_meta = {
                **v3b_meta,
                "target_semantics": "real_booking_probability",
                "recommended_model_sha256": EXPECTED_V3B_SHA256,
            }
            (tmp / "model_metadata_v3b.json").write_text(json.dumps(bad_sem_meta), encoding="utf-8")
            svc_bad_sem = OpportunityScoringService(
                models_dir=tmp, metadata_filename="model_metadata_v3b.json", enable_risk_flags=True
            )
            with self.assertRaises(ModelNotLoadedError) as ctx_sem:
                svc_bad_sem.load_artifacts()
            self.assertIn("simulated_operational_suitability", str(ctx_sem.exception))

    def test_v3b_startup_isolation_and_503_when_unavailable(self) -> None:
        with tempfile.TemporaryDirectory() as empty_dir:
            scoring_service_v3b.reset(models_dir=Path(empty_dir))
            test_app = create_app()
            with TestClient(test_app) as isolated_client:
                # App still starts; V1/V2/V3A stay loaded while V3B is unavailable
                health = isolated_client.get("/api/health").json()
                self.assertTrue(health["models"]["v1"]["loaded"])
                self.assertTrue(health["models"]["v2"]["loaded"])
                self.assertTrue(health["models"]["v3"]["loaded"])
                self.assertFalse(health["models"]["v3b"]["loaded"])
                self.assertEqual(health["models"]["v3b"]["status"], "unavailable")
                self.assertIsNotNone(health["models"]["v3b"]["error"])

                # V1/V2/V3A still work normally
                self.assertEqual(
                    isolated_client.post("/api/opportunities/score", json={"candidates": [BASELINE_SAFE]}).status_code,
                    200,
                )
                self.assertEqual(
                    isolated_client.post("/api/opportunities/score?version=v3", json={"candidates": [BASELINE_SAFE]}).status_code,
                    200,
                )

                # Both V3B score endpoints fail explicitly with 503 MODEL_UNAVAILABLE (no silent fallback)
                for path in ("/api/opportunities/v3b/score", "/api/opportunities/score?version=v3b"):
                    r = isolated_client.post(path, json={"candidates": [BASELINE_SAFE]})
                    self.assertEqual(r.status_code, 503)
                    self.assertEqual(r.json()["detail"]["code"], "MODEL_UNAVAILABLE")

                for path in ("/api/opportunities/v3b/model-info", "/api/opportunities/model-info?version=v3b"):
                    r = isolated_client.get(path)
                    self.assertEqual(r.status_code, 503)
                    self.assertEqual(r.json()["detail"]["code"], "MODEL_UNAVAILABLE")

    def test_v3b_endpoints_health_model_info_and_unknown_version(self) -> None:
        health = self.client.get("/api/health").json()
        self.assertTrue(health["models"]["v3b"]["loaded"])
        self.assertEqual(health["models"]["v3b"]["status"], "loaded")
        self.assertIsNone(health["models"]["v3b"]["error"])

        # Both model-info routes work & expose V3B metadata
        for path in ("/api/opportunities/v3b/model-info", "/api/opportunities/model-info?version=v3b"):
            res = self.client.get(path)
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["model_version"], "3.1.0")
            self.assertEqual(body["dataset_version"], "3.1.0")
            self.assertEqual(body["scoring_semantics"], "opportunity_suitability_score")
            self.assertEqual(body["target_semantics"], "simulated_operational_suitability")
            self.assertEqual(body["risk_flag_version"], FLAG_VERSION)
            self.assertEqual(len(body["feature_columns"]), 8)

        # Default endpoint remains V1
        default_info = self.client.get("/api/opportunities/model-info").json()
        self.assertEqual(default_info["model_version"], "1.0.0")
        default_score = self.client.post("/api/opportunities/score", json={"candidates": [BASELINE_SAFE]}).json()
        self.assertEqual(default_score["model_version"], "1.0.0")

        # Unknown version returns explicit 422 validation error
        bad_ver = self.client.post("/api/opportunities/score?version=v99", json={"candidates": [BASELINE_SAFE]})
        self.assertEqual(bad_ver.status_code, 422)

    def test_v3b_scoring_risk_flags_and_fail_closed_behavior(self) -> None:
        raw_pipe = joblib.load(AI_ENGINE_ROOT / "models" / "opportunity_model_v3b.joblib")

        cand_97_na = {
            **BASELINE_SAFE,
            "candidate_id": "cf-97-na",
            "weight_utilization_ratio": 0.97,
            "volume_utilization_ratio": 0.96,
            "vehicle_inspection_status": "needs_attention",
        }
        import pandas as pd

        expected_ml_scores = {
            c["candidate_id"]: round(
                float(raw_pipe.predict_proba(pd.DataFrame([c])[list(raw_pipe.feature_names_in_)])[:, 1][0]),
                6,
            )
            for c in (BASELINE_SAFE, cand_97_na, MULTI_RISK_CAND)
        }

        for path in ("/api/opportunities/v3b/score", "/api/opportunities/score?version=v3b"):
            res = self.client.post(path, json={"candidates": [BASELINE_SAFE, cand_97_na, MULTI_RISK_CAND]})
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["model_version"], "3.1.0")
            self.assertEqual(body["scoring_semantics"], "opportunity_suitability_score")
            self.assertEqual(body["target_semantics"], "simulated_operational_suitability")
            self.assertEqual(body["risk_flag_version"], FLAG_VERSION)

            by_id = {c["candidate_id"]: c for c in body["candidates"]}

            # Scores must equal raw ML scores unmodified by risk flags
            for cid, c in by_id.items():
                self.assertEqual(c["opportunity_suitability_score"], expected_ml_scores[cid])

            # Ordinary safe scenario -> empty risk flags
            self.assertEqual(by_id["baseline-cmp-001"]["risk_flags"], [])
            self.assertEqual(by_id["baseline-cmp-001"]["risk_flag_count"], 0)

            # 97% weight + 96% vol + needs_attention -> emits BOTH expected warnings
            cf_codes = [f["code"] for f in by_id["cf-97-na"]["risk_flags"]]
            self.assertEqual(cf_codes, ["INSPECTION_NEEDS_ATTENTION", "EXTREME_UTILIZATION_95PLUS"])
            self.assertEqual(by_id["cf-97-na"]["risk_flag_count"], 2)

            # Multiple risks emitted in canonical FLAG_ORDER
            multi_codes = [f["code"] for f in by_id["multi-risk-001"]["risk_flags"]]
            self.assertEqual(multi_codes, list(FLAG_ORDER))
            self.assertEqual(by_id["multi-risk-001"]["risk_flag_count"], 5)

        # Fail-closed 422 for invalid direct V3B API inputs
        invalid_cases = [
            {**BASELINE_SAFE, "vehicle_inspection_status": "experimental_check"},
            {**BASELINE_SAFE, "vehicle_inspection_status": "not_roadworthy"},
            {**BASELINE_SAFE, "weight_utilization_ratio": 1.05},
            {**BASELINE_SAFE, "volume_utilization_ratio": 1.20},
        ]
        for bad_cand in invalid_cases:
            for path in ("/api/opportunities/v3b/score", "/api/opportunities/score?version=v3b"):
                err_res = self.client.post(path, json={"candidates": [bad_cand]})
                self.assertEqual(err_res.status_code, 422)
                self.assertEqual(err_res.json()["detail"]["code"], "RISK_FLAG_INPUT_INVALID")

        # Unexpected exception inside risk-flag evaluator -> fail-closed HTTP 500 (never returns empty flags)
        with patch(
            "app.services.opportunity_scoring_service.evaluate_operational_risk_flags",
            side_effect=RuntimeError("simulated flag crash"),
        ):
            crash_res = self.client.post("/api/opportunities/v3b/score", json={"candidates": [BASELINE_SAFE]})
            self.assertEqual(crash_res.status_code, 500)
            self.assertEqual(crash_res.json()["detail"]["code"], "RISK_FLAG_EVALUATION_ERROR")

    def test_v1_v2_v3a_backward_compatibility_and_zero_risk_flag_leak(self) -> None:
        expected_scores = {"v1": 0.84859, "v2": 0.872379, "v3": 0.941449}
        for ver, expected_score in expected_scores.items():
            score_url = "/api/opportunities/score" if ver == "v1" else f"/api/opportunities/score?version={ver}"
            info_url = "/api/opportunities/model-info" if ver == "v1" else f"/api/opportunities/model-info?version={ver}"

            score_body = self.client.post(score_url, json={"candidates": [BASELINE_SAFE]}).json()
            self.assertNotIn("risk_flag_version", score_body)
            self.assertNotIn("target_semantics", score_body)
            cand_out = score_body["candidates"][0]
            self.assertEqual(cand_out["opportunity_suitability_score"], expected_score)
            self.assertNotIn("risk_flags", cand_out)
            self.assertNotIn("risk_flag_count", cand_out)

            info_body = self.client.get(info_url).json()
            self.assertNotIn("risk_flag_version", info_body)
            self.assertNotIn("target_semantics", info_body)


if __name__ == "__main__":
    unittest.main()
