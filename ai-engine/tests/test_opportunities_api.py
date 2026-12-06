import json
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app
from app.services.opportunity_scoring_service import scoring_service


def make_candidate(candidate_id: str, **overrides):
    base = {
        "candidate_id": candidate_id,
        "weight_utilization_ratio": 0.68,
        "volume_utilization_ratio": 0.64,
        "turnaround_time_hours": 6.0,
        "pickup_to_departure_buffer_hours": 2.5,
        "estimated_return_duration_hours": 8.0,
        "delivery_deadline_slack_hours": 14.0,
        "has_vehicle_preference": 1,
        "vehicle_inspection_status": "fit",
    }
    base.update(overrides)
    return base


class TestNexusOpportunityApi(unittest.TestCase):
    def setUp(self) -> None:
        default_models_dir = Path(__file__).resolve().parent.parent / "models"
        scoring_service.reset(default_models_dir)
        self.app = create_app()

    def tearDown(self) -> None:
        default_models_dir = Path(__file__).resolve().parent.parent / "models"
        scoring_service.reset(default_models_dir)

    def test_01_02_14_15_model_loaded_metadata_health_and_model_info(self) -> None:
        with TestClient(self.app) as client:
            # 1 & 14: Health endpoint preserves old fields & reports model loaded
            health_res = client.get("/api/health")
            self.assertEqual(health_res.status_code, 200)
            health_body = health_res.json()
            self.assertEqual(health_body["status"], "healthy")
            self.assertEqual(health_body["service"], "Nexus Load AI Engine")
            self.assertEqual(health_body["version"], "0.1.0")
            self.assertIn("timestamp", health_body)
            self.assertTrue(health_body["model_loaded"])
            self.assertEqual(health_body["model_status"], "loaded")

            # 2 & 15: Model info endpoint matches metadata & exposes no filesystem paths
            info_res = client.get("/api/opportunities/model-info")
            self.assertEqual(info_res.status_code, 200)
            info_body = info_res.json()
            self.assertTrue(info_body["success"])
            self.assertEqual(info_body["model_version"], "1.0.0")
            self.assertEqual(info_body["model_type"], "RandomForestClassifier")
            self.assertEqual(info_body["dataset_version"], "1.0.0")
            self.assertEqual(info_body["dataset_type"], "synthetic")
            self.assertEqual(info_body["target_name"], "opportunity_suitability")
            self.assertEqual(
                info_body["scoring_semantics"], "opportunity_suitability_score"
            )
            self.assertEqual(
                info_body["feature_columns"],
                [
                    "weight_utilization_ratio",
                    "volume_utilization_ratio",
                    "turnaround_time_hours",
                    "pickup_to_departure_buffer_hours",
                    "estimated_return_duration_hours",
                    "delivery_deadline_slack_hours",
                    "has_vehicle_preference",
                    "vehicle_inspection_status",
                ],
            )
            self.assertIn("test_default_threshold", info_body["training_metrics"])
            serialized = json.dumps(info_body)
            self.assertNotIn("/Users/", serialized)
            self.assertNotIn(".joblib", serialized)

    def test_03_single_candidate_valid_score(self) -> None:
        with TestClient(self.app) as client:
            res = client.post(
                "/api/opportunities/score",
                json={"candidates": [make_candidate("cand-single-001")]},
            )
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertTrue(body["success"])
            self.assertEqual(body["model_version"], "1.0.0")
            self.assertEqual(body["model_type"], "RandomForestClassifier")
            self.assertEqual(body["dataset_type"], "synthetic")
            self.assertEqual(body["scoring_semantics"], "opportunity_suitability_score")
            self.assertEqual(len(body["candidates"]), 1)

            item = body["candidates"][0]
            self.assertEqual(item["candidate_id"], "cand-single-001")
            self.assertEqual(item["rank"], 1)
            self.assertGreaterEqual(item["opportunity_suitability_score"], 0.0)
            self.assertLessEqual(item["opportunity_suitability_score"], 1.0)

    def test_04_05_06_multiple_candidates_ranking_order_and_id_preservation(self) -> None:
        strong_candidate = make_candidate(
            "cand-strong",
            weight_utilization_ratio=0.72,
            volume_utilization_ratio=0.68,
            turnaround_time_hours=8.0,
            pickup_to_departure_buffer_hours=3.0,
            delivery_deadline_slack_hours=18.0,
            vehicle_inspection_status="fit",
        )
        weak_candidate = make_candidate(
            "cand-weak",
            weight_utilization_ratio=0.18,
            volume_utilization_ratio=0.92,
            turnaround_time_hours=1.25,
            pickup_to_departure_buffer_hours=0.5,
            delivery_deadline_slack_hours=0.5,
            vehicle_inspection_status="needs_attention",
        )
        mid_candidate = make_candidate(
            "cand-mid",
            weight_utilization_ratio=0.50,
            volume_utilization_ratio=0.52,
            turnaround_time_hours=4.0,
            pickup_to_departure_buffer_hours=1.5,
            delivery_deadline_slack_hours=5.0,
            vehicle_inspection_status="unknown",
        )

        with TestClient(self.app) as client:
            res = client.post(
                "/api/opportunities/score",
                json={"candidates": [weak_candidate, mid_candidate, strong_candidate]},
            )
            self.assertEqual(res.status_code, 200)
            scored = res.json()["candidates"]
            self.assertEqual([c["rank"] for c in scored], [1, 2, 3])
            self.assertEqual(
                {c["candidate_id"] for c in scored},
                {"cand-weak", "cand-mid", "cand-strong"},
            )
            # Strictly descending score order
            scores = [c["opportunity_suitability_score"] for c in scored]
            self.assertEqual(scores, sorted(scores, reverse=True))
            self.assertEqual(scored[0]["candidate_id"], "cand-strong")
            self.assertEqual(scored[-1]["candidate_id"], "cand-weak")

    def test_07_duplicate_candidate_id_rejected(self) -> None:
        with TestClient(self.app) as client:
            res = client.post(
                "/api/opportunities/score",
                json={
                    "candidates": [
                        make_candidate("dup-id"),
                        make_candidate("dup-id"),
                    ]
                },
            )
            self.assertEqual(res.status_code, 422)

    def test_08_empty_candidates_rejected(self) -> None:
        with TestClient(self.app) as client:
            res = client.post("/api/opportunities/score", json={"candidates": []})
            self.assertEqual(res.status_code, 422)

    def test_09_more_than_100_candidates_rejected(self) -> None:
        many = [make_candidate(f"cand-{i:03d}") for i in range(101)]
        with TestClient(self.app) as client:
            res = client.post("/api/opportunities/score", json={"candidates": many})
            self.assertEqual(res.status_code, 422)

    def test_10_nan_and_infinity_rejected(self) -> None:
        with TestClient(self.app) as client:
            for bad_token in ("NaN", "Infinity", "-Infinity"):
                raw_json = json.dumps({"candidates": [make_candidate("bad-num")]})
                raw_json = raw_json.replace("0.68", bad_token, 1)
                res = client.post(
                    "/api/opportunities/score",
                    content=raw_json,
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(res.status_code, 422)

    def test_11_invalid_has_vehicle_preference_rejected(self) -> None:
        with TestClient(self.app) as client:
            for bad_pref in (2, -1, True, False, "1", 0.5):
                res = client.post(
                    "/api/opportunities/score",
                    json={
                        "candidates": [
                            make_candidate("bad-pref", has_vehicle_preference=bad_pref)
                        ]
                    },
                )
                self.assertEqual(res.status_code, 422)

    def test_12_unknown_inspection_status_handled_with_warning_and_ood_warning(self) -> None:
        with TestClient(self.app) as client:
            res = client.post(
                "/api/opportunities/score",
                json={
                    "candidates": [
                        make_candidate(
                            "unseen-cat",
                            vehicle_inspection_status="custom_pending_check",
                            delivery_deadline_slack_hours=48.0,
                        )
                    ]
                },
            )
            self.assertEqual(res.status_code, 200)
            body = res.json()
            item = body["candidates"][0]
            self.assertGreaterEqual(item["opportunity_suitability_score"], 0.0)
            self.assertLessEqual(item["opportunity_suitability_score"], 1.0)
            self.assertTrue(
                any("handle_unknown='ignore'" in w for w in item["warnings"])
            )
            self.assertTrue(
                any("outside simulated training range" in w for w in item["warnings"])
            )

    def test_13_unavailable_model_returns_503_while_health_stays_up(self) -> None:
        with tempfile.TemporaryDirectory() as empty_dir:
            scoring_service.reset(Path(empty_dir))
            app_no_model = create_app()
            with TestClient(app_no_model) as client:
                health_res = client.get("/api/health")
                self.assertEqual(health_res.status_code, 200)
                health_body = health_res.json()
                self.assertEqual(health_body["status"], "healthy")
                self.assertFalse(health_body["model_loaded"])
                self.assertEqual(health_body["model_status"], "unavailable")

                score_res = client.post(
                    "/api/opportunities/score",
                    json={"candidates": [make_candidate("cand-503")]},
                )
                self.assertEqual(score_res.status_code, 503)

                info_res = client.get("/api/opportunities/model-info")
                self.assertEqual(info_res.status_code, 503)


if __name__ == "__main__":
    unittest.main(verbosity=2)
