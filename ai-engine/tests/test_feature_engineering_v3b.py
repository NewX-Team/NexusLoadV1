import math
import tempfile
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline

import sys

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
if str(AI_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_ROOT))

from app.services.feature_engineering_v3b import (  # noqa: E402
    ALL_TRANSFORMED_INPUT_FEATURES_V3B,
    FEATURE_ENGINEERING_VERSION_V3B,
    RAW_INPUT_FEATURES_V3B,
    DerivedOpportunityFeaturesV3B,
)


class FeatureEngineeringV3BTest(unittest.TestCase):
    def test_preserves_8_raw_inputs_and_exact_formulas(self) -> None:
        row = {
            "weight_utilization_ratio": 0.96,
            "volume_utilization_ratio": 0.20,
            "turnaround_time_hours": 1.5,
            "pickup_to_departure_buffer_hours": 0.5,
            "estimated_return_duration_hours": 24.0,
            "delivery_deadline_slack_hours": 0.2,
            "has_vehicle_preference": 1,
            "vehicle_inspection_status": "needs_attention",
        }
        df = pd.DataFrame([row], columns=RAW_INPUT_FEATURES_V3B)
        fe = DerivedOpportunityFeaturesV3B()
        out = fe.fit_transform(df)

        self.assertEqual(FEATURE_ENGINEERING_VERSION_V3B, "3.1.0")
        self.assertEqual(list(fe.feature_names_in_), RAW_INPUT_FEATURES_V3B)
        self.assertEqual(list(out.columns), ALL_TRANSFORMED_INPUT_FEATURES_V3B)
        self.assertEqual(list(fe.get_feature_names_out()), ALL_TRANSFORMED_INPUT_FEATURES_V3B)

        rel_slack = 0.2 / 24.0
        self.assertAlmostEqual(float(out.loc[0, "relative_deadline_slack"]), rel_slack, places=6)
        self.assertAlmostEqual(float(out.loc[0, "utilization_mean"]), 0.58, places=6)
        self.assertAlmostEqual(float(out.loc[0, "utilization_imbalance"]), 0.76, places=6)
        self.assertAlmostEqual(float(out.loc[0, "max_utilization_ratio"]), 0.96, places=6)
        self.assertAlmostEqual(float(out.loc[0, "min_utilization_ratio"]), 0.20, places=6)
        self.assertAlmostEqual(float(out.loc[0, "log1p_turnaround_hours"]), math.log1p(1.5), places=6)
        self.assertAlmostEqual(float(out.loc[0, "log1p_deadline_slack_hours"]), math.log1p(0.2), places=6)

        expected_tight_long = max(0.0, 0.25 - rel_slack) * 4.0 * math.log1p(24.0 / 6.0)
        self.assertAlmostEqual(float(out.loc[0, "tight_rel_slack_x_long_trip"]), expected_tight_long, places=6)
        self.assertAlmostEqual(float(out.loc[0, "near_full_x_needs_attention"]), 0.96 - 0.85, places=6)
        self.assertAlmostEqual(float(out.loc[0, "needs_attention_x_long_trip"]), 24.0 - 12.0, places=6)

    def test_handles_zero_negative_nan_unseen_category_and_ndarray(self) -> None:
        df = pd.DataFrame(
            [
                {
                    "weight_utilization_ratio": 0.5,
                    "volume_utilization_ratio": 0.5,
                    "turnaround_time_hours": 1.0,
                    "pickup_to_departure_buffer_hours": 0.5,
                    "estimated_return_duration_hours": 0.2,  # denominator guarded at 1.0
                    "delivery_deadline_slack_hours": 0.0,
                    "has_vehicle_preference": 0,
                    "vehicle_inspection_status": "fit",
                },
                {
                    "weight_utilization_ratio": np.nan,
                    "volume_utilization_ratio": 0.4,
                    "turnaround_time_hours": 40.0,
                    "pickup_to_departure_buffer_hours": 2.0,
                    "estimated_return_duration_hours": None,
                    "delivery_deadline_slack_hours": 10.0,
                    "has_vehicle_preference": 1,
                    "vehicle_inspection_status": "experimental_status",
                },
                {
                    "weight_utilization_ratio": 0.96,
                    "volume_utilization_ratio": 0.4,
                    "turnaround_time_hours": 40.0,
                    "pickup_to_departure_buffer_hours": 2.0,
                    "estimated_return_duration_hours": 10.0,
                    "delivery_deadline_slack_hours": 10.0,
                    "has_vehicle_preference": 1,
                    "vehicle_inspection_status": "experimental_status",
                },
            ],
            columns=RAW_INPUT_FEATURES_V3B,
        )
        fe = DerivedOpportunityFeaturesV3B().fit(df)
        out = fe.transform(df)
        self.assertAlmostEqual(float(out.loc[0, "relative_deadline_slack"]), 0.0, places=6)
        self.assertTrue(np.isnan(out.loc[1, "utilization_mean"]))
        self.assertTrue(np.isnan(out.loc[1, "relative_deadline_slack"]))
        self.assertTrue(np.isnan(out.loc[1, "near_full_x_needs_attention"]))
        self.assertEqual(float(out.loc[2, "near_full_x_needs_attention"]), 0.0)

        # ndarray compatibility & joblib round-trip
        arr = df.to_numpy(dtype=object)
        out_arr = fe.transform(arr)
        self.assertEqual(list(out_arr.columns), ALL_TRANSFORMED_INPUT_FEATURES_V3B)

        pipe = Pipeline([("fe", DerivedOpportunityFeaturesV3B())])
        with tempfile.TemporaryDirectory() as tmpdir:
            p = Path(tmpdir) / "fe.joblib"
            joblib.dump(pipe, p)
            loaded = joblib.load(p)
            out_loaded = loaded.transform(df.iloc[[0]])
            self.assertEqual(list(out_loaded.columns), ALL_TRANSFORMED_INPUT_FEATURES_V3B)
            self.assertAlmostEqual(float(out_loaded.loc[0, "utilization_mean"]), 0.5, places=6)


if __name__ == "__main__":
    unittest.main()
