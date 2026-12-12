import json
import sys
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import SplineTransformer

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = AI_ENGINE_ROOT / "scripts"
for p in (AI_ENGINE_ROOT, SCRIPTS_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from app.services.feature_engineering_v3b import (  # noqa: E402
    RAW_INPUT_FEATURES_V3B,
    DerivedOpportunityFeaturesV3B,
)
from train_opportunity_model_v3b import (  # noqa: E402
    build_full_v3b_pipeline,
    compute_file_sha256,
)
from validate_synthetic_dataset_v3b import validate_v3b  # noqa: E402


class TrainingAndArtifactsV3BTest(unittest.TestCase):
    def test_v3b_dataset_and_artifacts_integrity_and_metadata(self) -> None:
        data_report = validate_v3b(AI_ENGINE_ROOT / "data" / "generated", verify_reproducibility=False)
        self.assertEqual(data_report["eligible_rows"], 18000)
        self.assertEqual(data_report["leakage_checks"], "ZERO_CROSS_SPLIT_GROUP_ID_OR_EXACT_ROW_LEAKAGE")

        models_dir = AI_ENGINE_ROOT / "models"
        model_path = models_dir / "opportunity_model_v3b.joblib"
        meta_path = models_dir / "model_metadata_v3b.json"
        metrics_path = models_dir / "training_metrics_v3b.json"
        fi_path = models_dir / "feature_importance_v3b.json"

        for f in (model_path, meta_path, metrics_path, fi_path):
            self.assertTrue(f.is_file(), f"Missing V3B artifact: {f}")

        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        self.assertEqual(meta["model_version"], "3.1.0")
        self.assertEqual(meta["dataset_version"], "3.1.0")
        self.assertEqual(meta["feature_columns"], RAW_INPUT_FEATURES_V3B)
        self.assertEqual(meta["target_semantics"], "simulated_operational_suitability")
        self.assertIn("not real booking probability", meta["score_disclaimer"].lower())
        self.assertEqual(meta["recommended_model_sha256"], compute_file_sha256(model_path))

        self.assertEqual(meta["splits"]["train_rows"], 12614)
        self.assertEqual(meta["splits"]["validation_rows"], 2690)
        self.assertEqual(meta["splits"]["test_rows"], 2696)

        required_slices = (
            "tight_rel_slack_0_25",
            "very_tight_slack_0_5h",
            "ultra_low_fill_0_12",
            "near_full_95",
            "long_turnaround_24_72h",
            "insp_needs_attention",
            "needs_attn_and_long_or_heavy",
            "tight_slack_and_short_turn",
            "severe_imbalance_50",
            "pickup_buffer_2h",
        )
        for s in required_slices:
            self.assertIn(s, meta["slice_test_summary"])
            self.assertGreater(meta["slice_test_summary"][s]["row_count"], 0)

        metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
        self.assertEqual(len(metrics["quantile_knot_stability_audit"]), 3)
        for k in ("7", "8", "9"):
            self.assertEqual(metrics["quantile_knot_stability_audit"][k]["dense_quantile_spline_features_with_dups"], {})
        self.assertEqual(len(metrics["validation_board"]), 9)  # 3 families x 3 calibration methods

    def test_loaded_v3b_pipeline_structure_and_inference_behavior(self) -> None:
        models_dir = AI_ENGINE_ROOT / "models"
        pipe = joblib.load(models_dir / "opportunity_model_v3b.joblib")

        self.assertIsInstance(pipe, Pipeline)
        self.assertEqual(list(pipe.feature_names_in_), RAW_INPUT_FEATURES_V3B)
        self.assertIsInstance(pipe.named_steps["feature_eng"], DerivedOpportunityFeaturesV3B)

        clf = pipe.named_steps["classifier"]
        self.assertIsInstance(clf, CalibratedClassifierCV)
        self.assertEqual(clf.method, "sigmoid")
        self.assertGreaterEqual(len(clf.calibrated_classifiers_), 5)

        fold0 = clf.calibrated_classifiers_[0].estimator
        prep = fold0.named_steps["preprocessor"]
        self.assertIsInstance(prep, ColumnTransformer)
        self.assertIsInstance(fold0.named_steps["estimator"], LogisticRegression)
        qspline = prep.named_transformers_["num_qspline"].named_steps["spline"]
        self.assertIsInstance(qspline, SplineTransformer)
        self.assertEqual(qspline.knots, "quantile")
        self.assertEqual(qspline.extrapolation, "constant")

        # Inference checks on 72h turnaround, tight deadline, unknown inspection, and baseline
        rows = [
            {  # baseline fit
                "weight_utilization_ratio": 0.68,
                "volume_utilization_ratio": 0.68,
                "turnaround_time_hours": 6.0,
                "pickup_to_departure_buffer_hours": 2.0,
                "estimated_return_duration_hours": 10.0,
                "delivery_deadline_slack_hours": 12.0,
                "has_vehicle_preference": 1,
                "vehicle_inspection_status": "fit",
            },
            {  # extreme 72h turnaround (must not freeze high like V3A)
                "weight_utilization_ratio": 0.68,
                "volume_utilization_ratio": 0.68,
                "turnaround_time_hours": 72.0,
                "pickup_to_departure_buffer_hours": 2.0,
                "estimated_return_duration_hours": 10.0,
                "delivery_deadline_slack_hours": 12.0,
                "has_vehicle_preference": 1,
                "vehicle_inspection_status": "fit",
            },
            {  # near-zero deadline on 30h trip
                "weight_utilization_ratio": 0.68,
                "volume_utilization_ratio": 0.68,
                "turnaround_time_hours": 6.0,
                "pickup_to_departure_buffer_hours": 2.0,
                "estimated_return_duration_hours": 30.0,
                "delivery_deadline_slack_hours": 0.05,
                "has_vehicle_preference": 1,
                "vehicle_inspection_status": "fit",
            },
            {  # unseen inspection category handled gracefully
                "weight_utilization_ratio": 0.50,
                "volume_utilization_ratio": 0.50,
                "turnaround_time_hours": 6.0,
                "pickup_to_departure_buffer_hours": 2.0,
                "estimated_return_duration_hours": 10.0,
                "delivery_deadline_slack_hours": 12.0,
                "has_vehicle_preference": 0,
                "vehicle_inspection_status": "temporary_inspection",
            },
        ]
        probs = pipe.predict_proba(pd.DataFrame(rows, columns=RAW_INPUT_FEATURES_V3B))[:, 1]
        self.assertTrue(np.all(np.isfinite(probs)))
        self.assertTrue(np.all((probs >= 0.0) & (probs <= 1.0)))
        self.assertGreater(float(probs[0]), 0.90)
        self.assertLess(float(probs[1]), 0.25)
        self.assertLess(float(probs[2]), 0.30)

    def test_all_candidate_families_fit_with_group_cv(self) -> None:
        rng = np.random.default_rng(123)
        n = 80
        X = pd.DataFrame(
            {
                "weight_utilization_ratio": rng.uniform(0.05, 0.98, n),
                "volume_utilization_ratio": rng.uniform(0.05, 0.98, n),
                "turnaround_time_hours": rng.uniform(1.0, 68.0, n),
                "pickup_to_departure_buffer_hours": rng.choice([0.5, 2.0, 5.0], n),
                "estimated_return_duration_hours": rng.uniform(2.0, 45.0, n),
                "delivery_deadline_slack_hours": rng.uniform(0.05, 40.0, n),
                "has_vehicle_preference": rng.integers(0, 2, n),
                "vehicle_inspection_status": rng.choice(["fit", "unknown", "needs_attention"], n),
            }
        )[RAW_INPUT_FEATURES_V3B]
        y = np.array([i % 2 for i in range(n)])
        groups = np.repeat(np.arange(20), 4)
        cv_splits = list(StratifiedGroupKFold(n_splits=4).split(X, y, groups))

        test_cfgs = [
            ("logistic_regression_quantile_spline", {"n_knots": 5, "C": 0.5}, "sigmoid"),
            ("hist_gradient_boosting", {"max_depth": 4, "learning_rate": 0.1, "min_samples_leaf": 10, "l2_regularization": 0.5, "max_iter": 20, "use_monotonic": True}, "sigmoid"),
            ("random_forest", {"n_estimators": 10, "max_depth": 5, "min_samples_leaf": 5, "max_features": "sqrt"}, "none"),
        ]
        for fam, params, cal in test_cfgs:
            p = build_full_v3b_pipeline(fam, params, calibration_method=cal, cv_splits=cv_splits if cal != "none" else None)
            p.fit(X, y)
            out = p.predict_proba(X.iloc[:5])[:, 1]
            self.assertEqual(out.shape, (5,))
            self.assertTrue(np.all((out >= 0.0) & (out <= 1.0)))


if __name__ == "__main__":
    unittest.main()
