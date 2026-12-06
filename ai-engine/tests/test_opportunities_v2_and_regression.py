import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = AI_ENGINE_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from app.main import app  # noqa: E402
from app.services.opportunity_scoring_service import scoring_service, scoring_service_v2  # noqa: E402
from validate_synthetic_dataset_v2 import validate_v2  # noqa: E402

REAL_SCENARIO_A_B = {
    "candidate_id": "real_company_ab_001",
    "weight_utilization_ratio": 0.011111,
    "volume_utilization_ratio": 0.09,
    "turnaround_time_hours": 4.0,
    "pickup_to_departure_buffer_hours": 2.0,
    "estimated_return_duration_hours": 24.0,
    "delivery_deadline_slack_hours": 35.983333,
    "has_vehicle_preference": 0,
    "vehicle_inspection_status": "fit",
}


class OpportunitiesV2AndRegressionTest(unittest.TestCase):
    def setUp(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        scoring_service.reset(models_dir=models_dir)
        scoring_service.load_artifacts()
        scoring_service_v2.reset(models_dir=models_dir)
        scoring_service_v2.load_artifacts()
        self.client = TestClient(app)

    def test_v1_artifacts_untouched_and_default_routes_remain_v1(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        data_dir = AI_ENGINE_ROOT / "data" / "generated"
        self.assertTrue((data_dir / "opportunity_eligible_v1.csv").is_file())
        self.assertTrue((models_dir / "opportunity_model_v1.joblib").is_file())
        self.assertTrue((models_dir / "model_metadata_v1.json").is_file())

        info_res = self.client.get("/api/opportunities/model-info")
        self.assertEqual(info_res.status_code, 200)
        info_body = info_res.json()
        self.assertEqual(info_body["model_version"], "1.0.0")
        self.assertEqual(info_body["model_type"], "RandomForestClassifier")
        self.assertEqual(len(info_body["feature_columns"]), 8)

    def test_v2_dataset_validation_passes_with_zero_leakage(self) -> None:
        report = validate_v2(AI_ENGINE_ROOT / "data" / "generated")
        self.assertGreaterEqual(report["eligible_rows"], 12000)
        self.assertLessEqual(report["eligible_rows"], 15000)
        self.assertEqual(report["ineligible_rows"], 1500)
        self.assertGreaterEqual(report["positive_rate"], 0.45)
        self.assertLessEqual(report["positive_rate"], 0.55)

        util_checks = report["inverted_u_checks"]["utilization"]
        self.assertGreater(util_checks["0.50-0.85"], util_checks["<0.15"])
        self.assertGreater(util_checks["0.50-0.85"], util_checks[">0.90"])

        turn_checks = report["inverted_u_checks"]["turnaround"]
        self.assertGreater(turn_checks["4-12h"], turn_checks["1-2.5h"])
        self.assertGreater(turn_checks["4-12h"], turn_checks[">=20h"])

    def test_health_reports_both_v1_and_v2_loaded(self) -> None:
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["model_loaded"])
        self.assertEqual(body["model_status"], "loaded")
        self.assertIn("models", body)
        self.assertTrue(body["models"]["v1"]["loaded"])
        self.assertTrue(body["models"]["v2"]["loaded"])

    def test_v2_model_info_endpoints_and_8_feature_contract(self) -> None:
        info_v1 = self.client.get("/api/opportunities/model-info").json()
        for path in ("/api/opportunities/v2/model-info", "/api/opportunities/model-info?version=v2"):
            res = self.client.get(path)
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["model_version"], "2.0.0")
            self.assertEqual(body["dataset_version"], "2.0.0")
            self.assertEqual(body["feature_columns"], info_v1["feature_columns"])
            self.assertIn("feature_observed_ranges", body["training_metrics"])
            self.assertIn("slice_test_summary", body["training_metrics"])

    def test_real_perusahaan_ab_scenario_has_zero_ood_warnings_on_v2(self) -> None:
        v1_res = self.client.post(
            "/api/opportunities/score",
            json={"candidates": [REAL_SCENARIO_A_B]},
        )
        self.assertEqual(v1_res.status_code, 200)
        v1_body = v1_res.json()
        self.assertEqual(v1_body["model_version"], "1.0.0")
        self.assertGreaterEqual(len(v1_body["candidates"][0]["warnings"]), 4)

        for path in ("/api/opportunities/v2/score", "/api/opportunities/score?version=v2"):
            v2_res = self.client.post(path, json={"candidates": [REAL_SCENARIO_A_B]})
            self.assertEqual(v2_res.status_code, 200)
            v2_body = v2_res.json()
            self.assertEqual(v2_body["model_version"], "2.0.0")
            self.assertEqual(v2_body["warnings"], [])
            self.assertEqual(v2_body["candidates"][0]["warnings"], [])
            score = v2_body["candidates"][0]["opportunity_suitability_score"]
            self.assertGreaterEqual(score, 0.0)
            self.assertLessEqual(score, 1.0)

    def test_v2_metadata_driven_ood_and_unseen_category(self) -> None:
        extreme_cand = {
            **REAL_SCENARIO_A_B,
            "candidate_id": "extreme_ood_001",
            "estimated_return_duration_hours": 120.0,
            "delivery_deadline_slack_hours": 150.0,
            "vehicle_inspection_status": "experimental_check",
        }
        res = self.client.post(
            "/api/opportunities/v2/score",
            json={"candidates": [extreme_cand]},
        )
        self.assertEqual(res.status_code, 200)
        cand_warnings = res.json()["candidates"][0]["warnings"]
        self.assertTrue(any("estimated_return_duration_hours" in w for w in cand_warnings))
        self.assertTrue(any("delivery_deadline_slack_hours" in w for w in cand_warnings))
        self.assertTrue(any("Unknown vehicle_inspection_status" in w for w in cand_warnings))

    def test_v2_ranking_monotonic_sanity_and_extra_field_rejection(self) -> None:
        payload = {
            "candidates": [
                {
                    "candidate_id": "ultra_low_tight",
                    "weight_utilization_ratio": 0.02,
                    "volume_utilization_ratio": 0.03,
                    "turnaround_time_hours": 1.1,
                    "pickup_to_departure_buffer_hours": 0.6,
                    "estimated_return_duration_hours": 24.0,
                    "delivery_deadline_slack_hours": 0.5,
                    "has_vehicle_preference": 0,
                    "vehicle_inspection_status": "needs_attention",
                },
                {
                    "candidate_id": "sweet_spot",
                    "weight_utilization_ratio": 0.72,
                    "volume_utilization_ratio": 0.68,
                    "turnaround_time_hours": 6.0,
                    "pickup_to_departure_buffer_hours": 3.0,
                    "estimated_return_duration_hours": 10.0,
                    "delivery_deadline_slack_hours": 14.0,
                    "has_vehicle_preference": 1,
                    "vehicle_inspection_status": "fit",
                },
            ]
        }
        res = self.client.post("/api/opportunities/v2/score", json=payload)
        self.assertEqual(res.status_code, 200)
        ranked = res.json()["candidates"]
        self.assertEqual(ranked[0]["candidate_id"], "sweet_spot")
        self.assertEqual(ranked[0]["rank"], 1)
        self.assertGreater(
            ranked[0]["opportunity_suitability_score"],
            ranked[1]["opportunity_suitability_score"],
        )

        # Extra 9th field rejected
        bad_payload = {
            "candidates": [{**REAL_SCENARIO_A_B, "pickup_lead_time_hours": 2.0}]
        }
        bad_res = self.client.post("/api/opportunities/v2/score", json=bad_payload)
        self.assertEqual(bad_res.status_code, 422)

    def test_v2_returns_503_when_v2_model_unavailable(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            scoring_service_v2.reset(models_dir=Path(tmpdir))
            try:
                res = self.client.post(
                    "/api/opportunities/v2/score",
                    json={"candidates": [REAL_SCENARIO_A_B]},
                )
                self.assertEqual(res.status_code, 503)
                self.assertEqual(res.json()["detail"]["code"], "MODEL_UNAVAILABLE")
            finally:
                scoring_service_v2.reset(models_dir=AI_ENGINE_ROOT / "models")
                scoring_service_v2.load_artifacts()


if __name__ == "__main__":
    unittest.main()
