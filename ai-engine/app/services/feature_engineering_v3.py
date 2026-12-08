"""V3A derived feature engineering transformer (keeps external 8-feature contract unchanged)."""

from __future__ import annotations

from typing import Any, List, Optional

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

RAW_INPUT_FEATURES_V3: List[str] = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
    "vehicle_inspection_status",
]

DERIVED_NUMERIC_FEATURES_V3: List[str] = [
    "relative_deadline_slack",
    "utilization_mean",
    "utilization_imbalance",
    "max_utilization_ratio",
]

ALL_PIPELINE_NUMERIC_FEATURES_V3: List[str] = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
    *DERIVED_NUMERIC_FEATURES_V3,
]

ALL_PIPELINE_CATEGORICAL_FEATURES_V3: List[str] = ["vehicle_inspection_status"]

ALL_TRANSFORMED_INPUT_FEATURES_V3: List[str] = (
    ALL_PIPELINE_NUMERIC_FEATURES_V3 + ALL_PIPELINE_CATEGORICAL_FEATURES_V3
)


class DerivedOpportunityFeaturesV3(BaseEstimator, TransformerMixin):
    """Add deterministic domain-engineered features inside the scikit-learn Pipeline.

    Accepts the exact 8 raw features from Express/FastAPI so training and inference
    share identical feature engineering without expanding the external API contract.
    """

    def fit(self, X: pd.DataFrame, y: Any = None) -> "DerivedOpportunityFeaturesV3":
        if isinstance(X, pd.DataFrame):
            self.feature_names_in_ = np.asarray(list(X.columns), dtype=object)
        else:
            self.feature_names_in_ = np.asarray(RAW_INPUT_FEATURES_V3, dtype=object)
        self.n_features_in_ = len(self.feature_names_in_)
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        if isinstance(X, pd.DataFrame):
            df = X.copy()
        else:
            df = pd.DataFrame(X, columns=RAW_INPUT_FEATURES_V3)

        w_util = pd.to_numeric(df["weight_utilization_ratio"], errors="coerce").astype(float)
        v_util = pd.to_numeric(df["volume_utilization_ratio"], errors="coerce").astype(float)
        ret_dur = pd.to_numeric(
            df["estimated_return_duration_hours"], errors="coerce"
        ).astype(float)
        slack = pd.to_numeric(df["delivery_deadline_slack_hours"], errors="coerce").astype(
            float
        )

        # Safe denominator guards against zero/NaN while preserving NaNs cleanly for SimpleImputer
        safe_dur = np.where(np.isnan(ret_dur), np.nan, np.maximum(ret_dur, 1.0))

        df["relative_deadline_slack"] = slack / safe_dur
        df["utilization_mean"] = 0.5 * (w_util + v_util)
        df["utilization_imbalance"] = np.abs(w_util - v_util)
        df["max_utilization_ratio"] = np.maximum(w_util, v_util)

        return df[ALL_TRANSFORMED_INPUT_FEATURES_V3]

    def get_feature_names_out(
        self, input_features: Optional[List[str]] = None
    ) -> np.ndarray:
        return np.asarray(ALL_TRANSFORMED_INPUT_FEATURES_V3, dtype=object)
