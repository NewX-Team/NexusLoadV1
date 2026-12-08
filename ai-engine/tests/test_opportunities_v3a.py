import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from fastapi.testclient import TestClient
from sklearn.model_selection import StratifiedGroupKFold

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = AI_ENGINE_ROOT / "scripts"
for path in (AI_ENGINE_ROOT, SCRIPTS_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from app.main import app  # noqa: E402
from app.services.feature_engineering_v3 import (  # noqa: E402
    ALL_TRANSFORMED_INPUT_FEATURES_V3,
    RAW_INPUT_FEATURES_V3,
    DerivedOpportunityFeaturesV3,
)
from app.services.opportunity_scoring_service import (  # noqa: E402
    ModelNotLoadedError,
    OpportunityScoringService,
    compute_file_sha256,
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
)
from train_opportunity_model_v3 import build_full_v3_pipeline  # noqa: E402
from validate_synthetic_dataset_v3 import validate_v3  # noqa: E402

SCENARIO_AB = {
    "candidate_id": "real_ab_001",
    "weight_utilization_ratio": 0.011111,
    "volume_utilization_ratio": 0.09,
    "turnaround_time_hours": 4.0,
    "pickup_to_departure_buffer_hours": 2.0,
    "estimated_return_duration_hours": 24.0,
    "delivery_deadline_slack_hours": 35.983333,
    "has_vehicle_preference": 1,
    "vehicle_inspection_status": "unknown",
}

SCENARIO_CD = {
    "candidate_id": "real_cd_001",
    "weight_utilization_ratio": 0.666667,
    "volume_utilization_ratio": 0.666667,
    "turnaround_time_hours": 4.0,
    "pickup_to_departure_buffer_hours": 2.0,
    "estimated_return_duration_hours": 4.0,
    "delivery_deadline_slack_hours": 16.0,
    "has_vehicle_preference": 1,
    "vehicle_inspection_status": "unknown",
}


class OpportunitiesV3ATest(unittest.TestCase):
    def setUp(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        scoring_service.reset(models_dir=models_dir)
        scoring_service.load_artifacts()
        scoring_service_v2.reset(models_dir=models_dir)
        scoring_service_v2.load_artifacts()
        scoring_service_v3.reset(models_dir=models_dir)
        scoring_service_v3.load_artifacts()
        self.client = TestClient(app)

    def test_v3_dataset_generator_and_validator_rules(self) -> None:
        report = validate_v3(AI_ENGINE_ROOT / "data" / "generated")
        self.assertGreaterEqual(report["eligible_rows"], 14000)
        self.assertEqual(report["ineligible_rows"], 1500)
        self.assertGreaterEqual(report["positive_rate"], 0.45)
        self.assertLessEqual(report["positive_rate"], 0.55)
        self.assertGreaterEqual(report["segment_shares"]["pickup_buffer_2h"], 0.55)
        self.assertGreaterEqual(report["segment_shares"]["tight_rel_slack_0_25"], 0.20)
        self.assertGreaterEqual(report["segment_shares"]["ultra_low_fill"], 0.20)
        self.assertLess(report["single_slack_roc_auc"], 0.68)

        util_checks = report["inverted_u_checks"]["utilization"]
        self.assertGreater(util_checks["0.50-0.85"], util_checks["<0.15"])
        self.assertGreater(util_checks["0.50-0.85"], util_checks[">0.90"])

        turn_checks = report["inverted_u_checks"]["turnaround"]
        self.assertGreater(turn_checks["4-12h"], turn_checks["1-2.5h"])
        self.assertGreater(turn_checks["4-12h"], turn_checks[">=20h"])

    def test_derived_feature_transformer_and_calibration_pipeline(self) -> None:
        df = pd.DataFrame([SCENARIO_AB, SCENARIO_CD])[RAW_INPUT_FEATURES_V3]
        transformer = DerivedOpportunityFeaturesV3()
        transformed = transformer.fit_transform(df)
        self.assertEqual(list(transformed.columns), ALL_TRANSFORMED_INPUT_FEATURES_V3)
        self.assertEqual(list(transformer.feature_names_in_), RAW_INPUT_FEATURES_V3)
        self.assertAlmostEqual(
            float(transformed.loc[0, "relative_deadline_slack"]), 35.983333 / 24.0, places=5
        )
        self.assertAlmostEqual(
            float(transformed.loc[0, "utilization_mean"]), 0.5 * (0.011111 + 0.09), places=5
        )
        self.assertAlmostEqual(
            float(transformed.loc[0, "utilization_imbalance"]), abs(0.011111 - 0.09), places=5
        )
        self.assertAlmostEqual(float(transformed.loc[0, "max_utilization_ratio"]), 0.09, places=5)

        # Verify training pipeline supports none, sigmoid, isotonic with StratifiedGroupKFold
        rng = np.random.default_rng(42)
        n = 60
        X_toy = pd.DataFrame(
            {
                "weight_utilization_ratio": rng.uniform(0.05, 0.95, n),
                "volume_utilization_ratio": rng.uniform(0.05, 0.95, n),
                "turnaround_time_hours": rng.uniform(1.0, 24.0, n),
                "pickup_to_departure_buffer_hours": np.full(n, 2.0),
                "estimated_return_duration_hours": rng.uniform(2.0, 30.0, n),
                "delivery_deadline_slack_hours": rng.uniform(0.5, 30.0, n),
                "has_vehicle_preference": rng.integers(0, 2, n),
                "vehicle_inspection_status": rng.choice(["fit", "unknown", "needs_attention"], n),
            }
        )[RAW_INPUT_FEATURES_V3]
        y_toy = np.array([i % 2 for i in range(n)])
        groups = np.repeat(np.arange(15), 4)
        cv_splits = list(StratifiedGroupKFold(n_splits=3).split(X_toy, y_toy, groups))

        for cal_method in ("none", "sigmoid", "isotonic"):
            pipe = build_full_v3_pipeline(
                "logistic_regression_spline",
                {"C": 1.0},
                calibration_method=cal_method,
                cv_splits=cv_splits if cal_method != "none" else None,
            )
            pipe.fit(X_toy, y_toy)
            probs = pipe.predict_proba(X_toy[:5])[:, 1]
            self.assertEqual(probs.shape, (5,))
            self.assertTrue(np.all((probs >= 0.0) & (probs <= 1.0)))

    def test_v1_v2_untouched_and_v3_artifacts_complete(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        for fname in (
            "opportunity_model_v1.joblib",
            "model_metadata_v1.json",
            "opportunity_model_v2.joblib",
            "model_metadata_v2.json",
            "opportunity_model_v3.joblib",
            "logistic_regression_v3.joblib",
            "random_forest_v3.joblib",
            "hist_gradient_boosting_v3.joblib",
            "model_metadata_v3.json",
            "training_metrics_v3.json",
            "feature_importance_v3.json",
        ):
            self.assertTrue((models_dir / fname).is_file(), f"Missing artifact: {fname}")

        metrics = json.loads((models_dir / "training_metrics_v3.json").read_text(encoding="utf-8"))
        self.assertEqual(metrics["model_version"], "3.0.0")
        self.assertEqual(len(metrics["validation_calibration_comparison"]), 9)
        self.assertTrue(metrics["counterfactual_sanity_checks"]["all_passed"])
        for req_slice in (
            "tight_rel_slack_0_25",
            "ultra_low_fill",
            "insp_needs_attention",
            "corridor_cross_island",
            "pickup_buffer_2h",
        ):
            self.assertIn(req_slice, metrics["selected_winner"] and metrics["test_slices"][metrics["selected_winner"]["family"]])

    def test_default_api_stays_v1_and_v3_endpoints_work_with_8_features(self) -> None:
        # Health lists v1, v2, v3
        health = self.client.get("/api/health").json()
        self.assertTrue(health["models"]["v1"]["loaded"])
        self.assertTrue(health["models"]["v2"]["loaded"])
        self.assertTrue(health["models"]["v3"]["loaded"])

        # Default endpoint MUST stay V1
        default_info = self.client.get("/api/opportunities/model-info").json()
        self.assertEqual(default_info["model_version"], "1.0.0")

        # V3 model info endpoints
        for path in ("/api/opportunities/v3/model-info", "/api/opportunities/model-info?version=v3"):
            res = self.client.get(path)
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["model_version"], "3.0.0")
            self.assertEqual(body["dataset_version"], "3.0.0")
            self.assertEqual(body["feature_columns"], RAW_INPUT_FEATURES_V3)
            self.assertEqual(body["training_metrics"]["calibration_method"], "sigmoid")
            self.assertIn("derived_features_inside_pipeline", body["training_metrics"])

        # V3 scoring on real scenarios A&B vs C&D -> zero OOD warnings, C&D > A&B
        for path in ("/api/opportunities/v3/score", "/api/opportunities/score?version=v3"):
            res = self.client.post(path, json={"candidates": [SCENARIO_AB, SCENARIO_CD]})
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["model_version"], "3.0.0")
            self.assertEqual(body["warnings"], [])
            self.assertEqual(body["candidates"][0]["candidate_id"], SCENARIO_CD["candidate_id"])
            self.assertEqual(body["candidates"][0]["rank"], 1)
            self.assertEqual(body["candidates"][1]["candidate_id"], SCENARIO_AB["candidate_id"])
            self.assertGreater(
                body["candidates"][0]["opportunity_suitability_score"],
                body["candidates"][1]["opportunity_suitability_score"],
            )

        # Extra 9th derived field MUST still be rejected on API boundary
        bad_res = self.client.post(
            "/api/opportunities/v3/score",
            json={"candidates": [{**SCENARIO_AB, "relative_deadline_slack": 1.5}]},
        )
        self.assertEqual(bad_res.status_code, 422)

    def test_v3_counterfactual_monotonicity_and_ood_via_api(self) -> None:
        base = {
            "weight_utilization_ratio": 0.68,
            "volume_utilization_ratio": 0.68,
            "turnaround_time_hours": 6.0,
            "pickup_to_departure_buffer_hours": 2.0,
            "estimated_return_duration_hours": 10.0,
            "delivery_deadline_slack_hours": 12.0,
            "has_vehicle_preference": 1,
        }
        payload = {
            "candidates": [
                {**base, "candidate_id": "insp_fit", "vehicle_inspection_status": "fit"},
                {**base, "candidate_id": "insp_unknown", "vehicle_inspection_status": "unknown"},
                {**base, "candidate_id": "insp_attn", "vehicle_inspection_status": "needs_attention"},
            ]
        }
        res = self.client.post("/api/opportunities/v3/score", json=payload)
        self.assertEqual(res.status_code, 200)
        by_id = {c["candidate_id"]: c["opportunity_suitability_score"] for c in res.json()["candidates"]}
        self.assertGreaterEqual(by_id["insp_fit"], by_id["insp_unknown"])
        self.assertGreater(by_id["insp_unknown"], by_id["insp_attn"])

        # OOD warning + unseen category handled gracefully
        ood_res = self.client.post(
            "/api/opportunities/v3/score",
            json={
                "candidates": [
                    {
                        **SCENARIO_AB,
                        "candidate_id": "ood_v3",
                        "estimated_return_duration_hours": 95.0,
                        "vehicle_inspection_status": "temporary_permit",
                    }
                ]
            },
        )
        self.assertEqual(ood_res.status_code, 200)
        warnings = ood_res.json()["candidates"][0]["warnings"]
        self.assertTrue(any("estimated_return_duration_hours" in w for w in warnings))
        self.assertTrue(any("Unknown vehicle_inspection_status" in w for w in warnings))

    def test_v3_returns_503_when_v3_unavailable(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            scoring_service_v3.reset(models_dir=Path(tmpdir))
            try:
                res = self.client.post(
                    "/api/opportunities/v3/score",
                    json={"candidates": [SCENARIO_AB]},
                )
                self.assertEqual(res.status_code, 503)
                self.assertEqual(res.json()["detail"]["code"], "MODEL_UNAVAILABLE")
            finally:
                scoring_service_v3.reset(models_dir=AI_ENGINE_ROOT / "models")
                scoring_service_v3.load_artifacts()

    def test_v3_artifact_integrity_verification_checks(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        v3_model_src = models_dir / "opportunity_model_v3.joblib"
        v3_meta_src = models_dir / "model_metadata_v3.json"
        v2_model_src = models_dir / "opportunity_model_v2.joblib"

        real_meta = json.loads(v3_meta_src.read_text(encoding="utf-8"))
        real_sha = compute_file_sha256(v3_model_src)

        # 1. Artefak dan checksum cocok & model V3A valid dimuat
        self.assertEqual(real_meta.get("recommended_model_sha256"), real_sha)
        svc_ok = OpportunityScoringService(models_dir=models_dir, metadata_filename="model_metadata_v3.json")
        svc_ok.load_artifacts()
        self.assertTrue(svc_ok.is_loaded)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)

            # 2. Artefak berubah 1 byte -> ditolak dengan SHA-256 mismatch
            corrupted_model = tmp / "opportunity_model_v3.joblib"
            raw_bytes = bytearray(v3_model_src.read_bytes())
            raw_bytes[-1] ^= 0x01
            corrupted_model.write_bytes(bytes(raw_bytes))
            (tmp / "model_metadata_v3.json").write_text(json.dumps(real_meta), encoding="utf-8")

            svc_corrupt = OpportunityScoringService(models_dir=tmp, metadata_filename="model_metadata_v3.json")
            with self.assertRaises(ModelNotLoadedError) as ctx_corrupt:
                svc_corrupt.load_artifacts()
            self.assertIn("SHA-256 mismatch", str(ctx_corrupt.exception))
            self.assertFalse(svc_corrupt.is_loaded)

            # 3a. Artefak V2 disalin ke nama file V3A (checksum tidak diubah) -> ditolak SHA-256 mismatch
            shutil.copyfile(v2_model_src, tmp / "opportunity_model_v3.joblib")
            svc_v2_swap = OpportunityScoringService(models_dir=tmp, metadata_filename="model_metadata_v3.json")
            with self.assertRaises(ModelNotLoadedError) as ctx_swap1:
                svc_v2_swap.load_artifacts()
            self.assertIn("SHA-256 mismatch", str(ctx_swap1.exception))

            # 3b. Artefak V2 disalin dengan checksum diperbarui ke hash V2 -> tetap ditolak pemeriksaan struktur V3A
            meta_v2_hash = {**real_meta, "recommended_model_sha256": compute_file_sha256(v2_model_src)}
            (tmp / "model_metadata_v3.json").write_text(json.dumps(meta_v2_hash), encoding="utf-8")
            with self.assertRaises(ModelNotLoadedError) as ctx_swap2:
                svc_v2_swap.load_artifacts()
            self.assertIn("DerivedOpportunityFeaturesV3", str(ctx_swap2.exception))

            # 4. Metadata checksum hilang -> ditolak
            shutil.copyfile(v3_model_src, tmp / "opportunity_model_v3.joblib")
            meta_no_sha = {k: v for k, v in real_meta.items() if k != "recommended_model_sha256"}
            (tmp / "model_metadata_v3.json").write_text(json.dumps(meta_no_sha), encoding="utf-8")
            svc_no_sha = OpportunityScoringService(models_dir=tmp, metadata_filename="model_metadata_v3.json")
            with self.assertRaises(ModelNotLoadedError) as ctx_nosha:
                svc_no_sha.load_artifacts()
            self.assertIn("recommended_model_sha256", str(ctx_nosha.exception))

            # 5. Struktur estimator tidak sesuai (mis. isotonic calibration) meski checksum valid -> ditolak
            rng = np.random.default_rng(7)
            n = 40
            X_toy = pd.DataFrame(
                {
                    "weight_utilization_ratio": rng.uniform(0.1, 0.9, n),
                    "volume_utilization_ratio": rng.uniform(0.1, 0.9, n),
                    "turnaround_time_hours": rng.uniform(2.0, 12.0, n),
                    "pickup_to_departure_buffer_hours": np.full(n, 2.0),
                    "estimated_return_duration_hours": rng.uniform(3.0, 20.0, n),
                    "delivery_deadline_slack_hours": rng.uniform(1.0, 20.0, n),
                    "has_vehicle_preference": rng.integers(0, 2, n),
                    "vehicle_inspection_status": rng.choice(["fit", "unknown", "needs_attention"], n),
                }
            )[RAW_INPUT_FEATURES_V3]
            y_toy = np.array([i % 2 for i in range(n)])
            groups = np.repeat(np.arange(10), 4)
            cv_splits = list(StratifiedGroupKFold(n_splits=2).split(X_toy, y_toy, groups))
            bad_iso_pipe = build_full_v3_pipeline(
                "logistic_regression_spline",
                {"C": 1.0},
                calibration_method="isotonic",
                cv_splits=cv_splits,
            )
            bad_iso_pipe.fit(X_toy, y_toy)
            bad_model_path = tmp / "opportunity_model_v3.joblib"
            joblib.dump(bad_iso_pipe, bad_model_path)
            meta_iso_hash = {**real_meta, "recommended_model_sha256": compute_file_sha256(bad_model_path)}
            (tmp / "model_metadata_v3.json").write_text(json.dumps(meta_iso_hash), encoding="utf-8")

            svc_bad_struct = OpportunityScoringService(models_dir=tmp, metadata_filename="model_metadata_v3.json")
            with self.assertRaises(ModelNotLoadedError) as ctx_bad_struct:
                svc_bad_struct.load_artifacts()
            self.assertIn("sigmoid", str(ctx_bad_struct.exception))

        # 6 & 7. V1 dan V2 tetap dimuat dan berfungsi normal
        svc_v1 = OpportunityScoringService(models_dir=models_dir, metadata_filename="model_metadata_v1.json")
        svc_v2 = OpportunityScoringService(models_dir=models_dir, metadata_filename="model_metadata_v2.json")
        svc_v1.load_artifacts()
        svc_v2.load_artifacts()
        self.assertTrue(svc_v1.is_loaded)
        self.assertTrue(svc_v2.is_loaded)


if __name__ == "__main__":
    unittest.main()
