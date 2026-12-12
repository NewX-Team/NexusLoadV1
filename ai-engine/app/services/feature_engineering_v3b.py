"""V3B deterministic derived feature engineering transformer (preserves 8-feature external contract)."""

from __future__ import annotations

from typing import Any, List, Optional

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

FEATURE_ENGINEERING_VERSION_V3B = "3.1.0"

RAW_INPUT_FEATURES_V3B: List[str] = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
    "vehicle_inspection_status",
]

DERIVED_CORE_FEATURES_V3B: List[str] = [
    "relative_deadline_slack",
    "utilization_mean",
    "utilization_imbalance",
    "max_utilization_ratio",
    "min_utilization_ratio",
]

LOG1P_DURATION_FEATURES_V3B: List[str] = [
    "log1p_turnaround_hours",
    "log1p_pickup_buffer_hours",
    "log1p_return_duration_hours",
    "log1p_deadline_slack_hours",
    "log1p_relative_deadline_slack",
]

# Domain-motivated operational interaction features (deterministic, zero target usage)
INTERACTION_FEATURES_V3B: List[str] = [
    "tight_rel_slack_x_long_trip",
    "very_tight_abs_slack_x_short_turn",
    "near_full_x_needs_attention",
    "high_util_x_long_trip",
    "imbalance_x_deadline_pressure",
    "long_turnaround_x_low_util",
    "needs_attention_x_long_trip",
    "heavy_load_x_tight_buffer",
    "imbalance_x_rush_turn",
    "sweet_util_x_healthy_turn",
]

# Feature routing groups for spline stability (avoids duplicate quantile knots on
# binary / discrete-mode features like has_vehicle_preference & pickup_buffer=2.0h)
DENSE_QUANTILE_SPLINE_FEATURES_V3B: List[str] = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "relative_deadline_slack",
    "utilization_mean",
    "utilization_imbalance",
    "max_utilization_ratio",
    "min_utilization_ratio",
    "log1p_turnaround_hours",
    "log1p_return_duration_hours",
    "log1p_deadline_slack_hours",
    "log1p_relative_deadline_slack",
]

UNIFORM_SPLINE_BUFFER_FEATURES_V3B: List[str] = [
    "pickup_to_departure_buffer_hours",
    "log1p_pickup_buffer_hours",
]

DIRECT_SCALED_NUMERIC_FEATURES_V3B: List[str] = [
    "has_vehicle_preference",
    *INTERACTION_FEATURES_V3B,
]

ALL_PIPELINE_NUMERIC_FEATURES_V3B: List[str] = (
    DENSE_QUANTILE_SPLINE_FEATURES_V3B
    + UNIFORM_SPLINE_BUFFER_FEATURES_V3B
    + DIRECT_SCALED_NUMERIC_FEATURES_V3B
)

ALL_PIPELINE_CATEGORICAL_FEATURES_V3B: List[str] = ["vehicle_inspection_status"]

ALL_TRANSFORMED_INPUT_FEATURES_V3B: List[str] = (
    ALL_PIPELINE_NUMERIC_FEATURES_V3B + ALL_PIPELINE_CATEGORICAL_FEATURES_V3B
)


class DerivedOpportunityFeaturesV3B(BaseEstimator, TransformerMixin):
    """Deterministic feature engineering inside scikit-learn Pipelines for V3B.

    Accepts the exact 8 external Express/FastAPI input columns, preserves them,
    and appends operational ratios, log1p duration transforms, and risk-interaction
    features without leaking any target or dataset metadata.
    """

    def fit(self, X: pd.DataFrame, y: Any = None) -> "DerivedOpportunityFeaturesV3B":
        if isinstance(X, pd.DataFrame):
            self.feature_names_in_ = np.asarray(list(X.columns), dtype=object)
        else:
            self.feature_names_in_ = np.asarray(RAW_INPUT_FEATURES_V3B, dtype=object)
        self.n_features_in_ = len(self.feature_names_in_)
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        if isinstance(X, pd.DataFrame):
            df = X.copy()
        else:
            df = pd.DataFrame(X, columns=RAW_INPUT_FEATURES_V3B)

        w_util = pd.to_numeric(df["weight_utilization_ratio"], errors="coerce").to_numpy(dtype=float)
        v_util = pd.to_numeric(df["volume_utilization_ratio"], errors="coerce").to_numpy(dtype=float)
        turn = pd.to_numeric(df["turnaround_time_hours"], errors="coerce").to_numpy(dtype=float)
        buf = pd.to_numeric(df["pickup_to_departure_buffer_hours"], errors="coerce").to_numpy(dtype=float)
        ret_dur = pd.to_numeric(df["estimated_return_duration_hours"], errors="coerce").to_numpy(dtype=float)
        slack = pd.to_numeric(df["delivery_deadline_slack_hours"], errors="coerce").to_numpy(dtype=float)
        pref = pd.to_numeric(df["has_vehicle_preference"], errors="coerce").to_numpy(dtype=float)

        df["weight_utilization_ratio"] = w_util
        df["volume_utilization_ratio"] = v_util
        df["turnaround_time_hours"] = turn
        df["pickup_to_departure_buffer_hours"] = buf
        df["estimated_return_duration_hours"] = ret_dur
        df["delivery_deadline_slack_hours"] = slack
        df["has_vehicle_preference"] = pref

        # Safe clipped copies for derived calculations while preserving NaNs cleanly for SimpleImputer
        safe_dur = np.where(np.isnan(ret_dur), np.nan, np.maximum(ret_dur, 1.0))
        safe_slack = np.where(np.isnan(slack), np.nan, np.maximum(slack, 0.0))
        safe_turn = np.where(np.isnan(turn), np.nan, np.maximum(turn, 0.0))
        safe_buf = np.where(np.isnan(buf), np.nan, np.maximum(buf, 0.0))
        safe_w = np.where(np.isnan(w_util), np.nan, np.maximum(w_util, 0.0))
        safe_v = np.where(np.isnan(v_util), np.nan, np.maximum(v_util, 0.0))

        rel_slack = safe_slack / safe_dur
        u_mean = 0.5 * (safe_w + safe_v)
        u_imb = np.abs(safe_w - safe_v)
        u_max = np.maximum(safe_w, safe_v)
        u_min = np.minimum(safe_w, safe_v)

        df["relative_deadline_slack"] = rel_slack
        df["utilization_mean"] = u_mean
        df["utilization_imbalance"] = u_imb
        df["max_utilization_ratio"] = u_max
        df["min_utilization_ratio"] = u_min

        # Nonnegative duration & slack log1p transforms
        df["log1p_turnaround_hours"] = np.log1p(safe_turn)
        df["log1p_pickup_buffer_hours"] = np.log1p(safe_buf)
        df["log1p_return_duration_hours"] = np.log1p(safe_dur)
        df["log1p_deadline_slack_hours"] = np.log1p(safe_slack)
        df["log1p_relative_deadline_slack"] = np.log1p(np.maximum(0.0, rel_slack))

        # Inspection indicator preserving NaNs only if both input status missing is unneeded (string categorical)
        insp_norm = (
            df["vehicle_inspection_status"]
            .fillna("")
            .astype(str)
            .str.strip()
            .str.lower()
            .to_numpy()
        )
        is_needs_attn = (insp_norm == "needs_attention").astype(float)

        # Compound operational interaction features
        tight_rel_sev = np.maximum(0.0, 0.25 - np.maximum(0.0, rel_slack)) * 4.0
        tight_abs_exp = np.exp(-2.0 * safe_slack)
        rush_exp = np.exp(-0.70 * np.maximum(0.0, safe_turn - 1.0))

        df["tight_rel_slack_x_long_trip"] = tight_rel_sev * np.log1p(safe_dur / 6.0)
        df["very_tight_abs_slack_x_short_turn"] = tight_abs_exp * rush_exp
        df["near_full_x_needs_attention"] = np.maximum(0.0, u_max - 0.85) * is_needs_attn
        df["high_util_x_long_trip"] = np.maximum(0.0, u_max - 0.80) * np.log1p(safe_dur / 10.0)
        df["imbalance_x_deadline_pressure"] = u_imb * (tight_rel_sev + tight_abs_exp)
        df["long_turnaround_x_low_util"] = np.maximum(0.0, safe_turn - 12.0) * (
            1.0 - np.minimum(1.0, np.maximum(0.0, u_mean))
        )
        df["needs_attention_x_long_trip"] = is_needs_attn * np.maximum(0.0, safe_dur - 12.0)
        df["heavy_load_x_tight_buffer"] = np.maximum(0.0, u_max - 0.72) * np.exp(
            -1.10 * np.maximum(0.0, safe_buf - 0.5)
        )
        df["imbalance_x_rush_turn"] = u_imb * np.exp(-0.50 * np.maximum(0.0, safe_turn - 1.0))

        sweet_util = np.maximum(0.0, 1.0 - 2.4 * np.abs(u_mean - 0.68))
        healthy_turn = np.where(
            np.isnan(safe_turn),
            np.nan,
            np.where(
                (safe_turn >= 3.5) & (safe_turn <= 11.5),
                1.0,
                np.maximum(0.0, 1.0 - 0.12 * np.where(safe_turn < 3.5, 3.5 - safe_turn, safe_turn - 11.5)),
            ),
        )
        df["sweet_util_x_healthy_turn"] = sweet_util * healthy_turn

        return df[ALL_TRANSFORMED_INPUT_FEATURES_V3B]

    def get_feature_names_out(
        self, input_features: Optional[List[str]] = None
    ) -> np.ndarray:
        return np.asarray(ALL_TRANSFORMED_INPUT_FEATURES_V3B, dtype=object)
