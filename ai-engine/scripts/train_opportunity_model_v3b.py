#!/usr/bin/env python3
"""Nexus Opportunity Engine V3B — Multi-Family Training, Calibration, Slice & Counterfactual Evaluation.

Strict discipline:
- Validates V3B synthetic dataset first via validate_synthetic_dataset_v3b.validate_v3b
  and asserts zero forbidden metadata leakage & zero split group/row overlap.
- Preserves the exact 8 external input features via DerivedOpportunityFeaturesV3B.
- Compares three candidate families on 5-fold StratifiedGroupKFold (Train only):
    A. LogisticRegression + Quantile Splines (constant extrapolation) + explicit interactions
    B. HistGradientBoostingClassifier (regularization + operationally safe monotonic constraints)
    C. RandomForestClassifier (constrained tree ensemble)
- Compares calibration (none vs sigmoid vs isotonic) strictly on untouched Validation split
  and gates winner selection via Validation counterfactual sanity checks + multi-metric criteria.
- Refits on Train + Validation and evaluates ONCE on held-out Test split (including 10 slices
  and reference comparison against V3A).
- Writes opportunity_model_v3b.joblib, model_metadata_v3b.json (with post-save SHA-256),
  training_metrics_v3b.json, and feature_importance_v3b.json without modifying V1/V2/V3A.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
import warnings
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.exceptions import ConvergenceWarning
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    balanced_accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    log_loss,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, SplineTransformer, StandardScaler

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
if str(AI_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_ROOT))

from app.services.feature_engineering_v3b import (  # noqa: E402
    ALL_PIPELINE_CATEGORICAL_FEATURES_V3B,
    ALL_PIPELINE_NUMERIC_FEATURES_V3B,
    DENSE_QUANTILE_SPLINE_FEATURES_V3B,
    DIRECT_SCALED_NUMERIC_FEATURES_V3B,
    FEATURE_ENGINEERING_VERSION_V3B,
    RAW_INPUT_FEATURES_V3B,
    UNIFORM_SPLINE_BUFFER_FEATURES_V3B,
    DerivedOpportunityFeaturesV3B,
)
from validate_synthetic_dataset_v3b import (  # noqa: E402
    FORBIDDEN_FEATURE_NAMES,
    validate_v3b,
)

MODEL_VERSION = "3.1.0"
DATASET_VERSION = "3.1.0"
TARGET_COLUMN = "opportunity_suitability"
TARGET_SEMANTICS = "simulated_operational_suitability"
RANDOM_SEED = 20261211
DEFAULT_THRESHOLD = 0.50
N_CV_FOLDS = 5

CONTINUOUS_OOD_FEATURES = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
]

# Preprocessed numeric feature monotonic directions ONLY where operationally sound
# (+1 strictly non-decreasing suitability when all else held fixed; -1 non-increasing; 0 unconstrained)
MONOTONIC_DIRECTION_MAP: Dict[str, int] = {
    "delivery_deadline_slack_hours": 1,
    "relative_deadline_slack": 1,
    "log1p_deadline_slack_hours": 1,
    "log1p_relative_deadline_slack": 1,
    "utilization_imbalance": -1,
    "tight_rel_slack_x_long_trip": -1,
    "very_tight_abs_slack_x_short_turn": -1,
    "near_full_x_needs_attention": -1,
    "high_util_x_long_trip": -1,
    "imbalance_x_deadline_pressure": -1,
    "long_turnaround_x_low_util": -1,
    "needs_attention_x_long_trip": -1,
    "heavy_load_x_tight_buffer": -1,
    "imbalance_x_rush_turn": -1,
    "sweet_util_x_healthy_turn": 1,
}


def compute_file_sha256(file_path: Path) -> str:
    digest = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def build_hgb_monotonic_vector() -> List[int]:
    # ColumnTransformer concatenates ALL_PIPELINE_NUMERIC_FEATURES_V3B (26) + OHE(vehicle_inspection_status -> 3)
    vec = [MONOTONIC_DIRECTION_MAP.get(col, 0) for col in ALL_PIPELINE_NUMERIC_FEATURES_V3B]
    vec.extend([0, 0, 0])  # OHE categories ('fit', 'needs_attention', 'unknown') remain unconstrained
    return vec


def inspect_quantile_knot_stability(X_train: pd.DataFrame, n_knots: int) -> Dict[str, Any]:
    """Audit quantile knot uniqueness across transformed features to guard against duplicate knots."""
    fe = DerivedOpportunityFeaturesV3B().fit(X_train)
    df_trans = fe.transform(X_train)
    dense_dups: Dict[str, int] = {}
    excluded_dups: Dict[str, int] = {}

    for col in DENSE_QUANTILE_SPLINE_FEATURES_V3B:
        qs = np.quantile(df_trans[col].to_numpy(dtype=float), np.linspace(0.0, 1.0, n_knots))
        dups = int(len(qs) - len(np.unique(np.round(qs, 8))))
        if dups > 0:
            dense_dups[col] = dups

    for col in UNIFORM_SPLINE_BUFFER_FEATURES_V3B + ["has_vehicle_preference"]:
        qs = np.quantile(df_trans[col].to_numpy(dtype=float), np.linspace(0.0, 1.0, n_knots))
        excluded_dups[col] = int(len(qs) - len(np.unique(np.round(qs, 8))))

    return {
        "n_knots": n_knots,
        "dense_quantile_spline_features_with_dups": dense_dups,
        "routed_away_features_dups_if_quantile_used": excluded_dups,
    }


def _make_preprocessor(family: str, params: Dict[str, Any]) -> ColumnTransformer:
    cat_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )

    if family == "logistic_regression_quantile_spline":
        n_knots = int(params.get("n_knots", 8))
        return ColumnTransformer(
            transformers=[
                (
                    "num_qspline",
                    Pipeline(
                        steps=[
                            ("imputer", SimpleImputer(strategy="median")),
                            (
                                "spline",
                                SplineTransformer(
                                    n_knots=n_knots,
                                    degree=2,
                                    knots="quantile",
                                    extrapolation="constant",
                                    include_bias=False,
                                ),
                            ),
                            ("scaler", StandardScaler()),
                        ]
                    ),
                    DENSE_QUANTILE_SPLINE_FEATURES_V3B,
                ),
                (
                    "num_uspline_buf",
                    Pipeline(
                        steps=[
                            ("imputer", SimpleImputer(strategy="median")),
                            (
                                "spline",
                                SplineTransformer(
                                    n_knots=5,
                                    degree=2,
                                    knots="uniform",
                                    extrapolation="constant",
                                    include_bias=False,
                                ),
                            ),
                            ("scaler", StandardScaler()),
                        ]
                    ),
                    UNIFORM_SPLINE_BUFFER_FEATURES_V3B,
                ),
                (
                    "num_direct",
                    Pipeline(
                        steps=[
                            ("imputer", SimpleImputer(strategy="median")),
                            ("scaler", StandardScaler()),
                        ]
                    ),
                    DIRECT_SCALED_NUMERIC_FEATURES_V3B,
                ),
                ("cat", cat_pipe, ALL_PIPELINE_CATEGORICAL_FEATURES_V3B),
            ],
            remainder="drop",
        )

    return ColumnTransformer(
        transformers=[
            ("num", SimpleImputer(strategy="median"), ALL_PIPELINE_NUMERIC_FEATURES_V3B),
            ("cat", cat_pipe, ALL_PIPELINE_CATEGORICAL_FEATURES_V3B),
        ],
        remainder="drop",
    )


def build_base_estimator_pipeline(family: str, params: Dict[str, Any]) -> Pipeline:
    preprocessor = _make_preprocessor(family, params)

    if family == "dummy":
        return Pipeline(
            steps=[
                ("preprocessor", preprocessor),
                ("estimator", DummyClassifier(strategy="prior", random_state=RANDOM_SEED)),
            ]
        )
    if family == "logistic_regression_quantile_spline":
        return Pipeline(
            steps=[
                ("preprocessor", preprocessor),
                (
                    "estimator",
                    LogisticRegression(
                        C=float(params["C"]),
                        max_iter=4000,
                        random_state=RANDOM_SEED,
                        solver="lbfgs",
                    ),
                ),
            ]
        )
    if family == "hist_gradient_boosting":
        mono = build_hgb_monotonic_vector() if params.get("use_monotonic", False) else None
        return Pipeline(
            steps=[
                ("preprocessor", preprocessor),
                (
                    "estimator",
                    HistGradientBoostingClassifier(
                        max_depth=int(params["max_depth"]),
                        learning_rate=float(params["learning_rate"]),
                        min_samples_leaf=int(params["min_samples_leaf"]),
                        l2_regularization=float(params["l2_regularization"]),
                        max_iter=int(params.get("max_iter", 300)),
                        monotonic_cst=mono,
                        random_state=RANDOM_SEED,
                    ),
                ),
            ]
        )
    if family == "random_forest":
        return Pipeline(
            steps=[
                ("preprocessor", preprocessor),
                (
                    "estimator",
                    RandomForestClassifier(
                        n_estimators=int(params["n_estimators"]),
                        max_depth=int(params["max_depth"]),
                        min_samples_leaf=int(params["min_samples_leaf"]),
                        max_features=params["max_features"],
                        class_weight=params.get("class_weight"),
                        random_state=RANDOM_SEED,
                        n_jobs=1,
                    ),
                ),
            ]
        )
    raise ValueError(f"Unsupported model family: {family}")


def build_full_v3b_pipeline(
    family: str,
    params: Dict[str, Any],
    *,
    calibration_method: str = "none",
    cv_splits: Optional[List[Tuple[np.ndarray, np.ndarray]]] = None,
) -> Pipeline:
    inner = build_base_estimator_pipeline(family, params)
    if calibration_method == "none":
        clf_step: Any = inner
    elif calibration_method in ("sigmoid", "isotonic"):
        assert cv_splits is not None and len(cv_splits) >= 2
        clf_step = CalibratedClassifierCV(
            estimator=inner,
            method=calibration_method,
            cv=cv_splits,
        )
    else:
        raise ValueError(f"Unsupported calibration method: {calibration_method}")

    return Pipeline(
        steps=[
            ("feature_eng", DerivedOpportunityFeaturesV3B()),
            ("classifier", clf_step),
        ]
    )


def compute_calibration_report(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    n_bins: int = 10,
) -> Dict[str, Any]:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    mce = 0.0
    bin_rows: List[Dict[str, Any]] = []
    n_total = len(y_prob)

    for i in range(n_bins):
        low, high = float(bins[i]), float(bins[i + 1])
        mask = (y_prob >= low) & (y_prob < high if i < n_bins - 1 else y_prob <= high)
        count = int(np.sum(mask))
        if count == 0:
            continue
        mean_pred = float(np.mean(y_prob[mask]))
        emp_pos = float(np.mean(y_true[mask]))
        gap = abs(emp_pos - mean_pred)
        ece += (count / n_total) * gap
        mce = max(mce, gap)
        bin_rows.append(
            {
                "bin_range": [round(low, 2), round(high, 2)],
                "count": count,
                "mean_predicted": round(mean_pred, 4),
                "empirical_positive_rate": round(emp_pos, 4),
                "signed_diff": round(emp_pos - mean_pred, 4),
                "abs_gap": round(gap, 4),
            }
        )

    return {"ece": round(ece, 4), "mce": round(mce, 4), "bins": bin_rows}


def compute_group_ranking_metrics(
    group_ids: np.ndarray,
    y_true: np.ndarray,
    y_prob: np.ndarray,
    k: int = 3,
) -> Dict[str, Any]:
    df_rank = pd.DataFrame(
        {"group_id": group_ids, "y_true": y_true.astype(int), "y_prob": y_prob.astype(float)}
    )
    precisions_all: List[float] = []
    precisions_rel: List[float] = []
    ndcgs_rel: List[float] = []

    for _, grp in df_rank.groupby("group_id", sort=False):
        grp_sorted = grp.sort_values(by="y_prob", ascending=False, kind="mergesort")
        top_k = grp_sorted["y_true"].iloc[:k].to_numpy()
        denom = min(k, len(grp_sorted))
        p_at_k = float(np.sum(top_k) / denom) if denom > 0 else 0.0
        precisions_all.append(p_at_k)

        ideal_sorted = np.sort(grp["y_true"].to_numpy())[::-1][:k]
        dcg = sum(float(rel) / math.log2(rank + 2) for rank, rel in enumerate(top_k))
        idcg = sum(float(rel) / math.log2(rank + 2) for rank, rel in enumerate(ideal_sorted))
        if idcg > 0:
            precisions_rel.append(p_at_k)
            ndcgs_rel.append(dcg / idcg)

    return {
        "total_groups": int(df_rank["group_id"].nunique()),
        "groups_with_positives": len(ndcgs_rel),
        f"precision_at_{k}_all_groups": round(float(np.mean(precisions_all)), 4) if precisions_all else 0.0,
        f"precision_at_{k}_relevant_groups": round(float(np.mean(precisions_rel)), 4) if precisions_rel else 0.0,
        f"ndcg_at_{k}": round(float(np.mean(ndcgs_rel)), 4) if ndcgs_rel else 0.0,
    }


def evaluate_predictions(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    group_ids: np.ndarray,
    threshold: float = DEFAULT_THRESHOLD,
) -> Dict[str, Any]:
    y_prob_clean = np.clip(y_prob.astype(float), 0.0, 1.0)
    y_pred = (y_prob_clean >= threshold).astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    ranking = compute_group_ranking_metrics(group_ids, y_true, y_prob_clean, k=3)
    cal = compute_calibration_report(y_true, y_prob_clean, n_bins=10)
    has_both = len(np.unique(y_true)) > 1

    return {
        "row_count": int(len(y_true)),
        "positive_rate": round(float(np.mean(y_true)), 4) if len(y_true) > 0 else 0.0,
        "mean_predicted_score": round(float(np.mean(y_prob_clean)), 4) if len(y_prob_clean) > 0 else 0.0,
        "threshold": round(float(threshold), 4),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob_clean)), 4) if has_both else 0.0,
        "pr_auc": round(float(average_precision_score(y_true, y_prob_clean)), 4) if has_both else 0.0,
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "log_loss": round(float(log_loss(y_true, np.clip(y_prob_clean, 1e-15, 1.0 - 1e-15), labels=[0, 1])), 4),
        "brier_score": round(float(brier_score_loss(y_true, y_prob_clean)), 4),
        "ece": cal["ece"],
        "mce": cal["mce"],
        "calibration_bins": cal["bins"],
        "confusion_matrix": {
            "labels": [0, 1],
            "matrix": cm.tolist(),
            "tn": int(cm[0, 0]),
            "fp": int(cm[0, 1]),
            "fn": int(cm[1, 0]),
            "tp": int(cm[1, 1]),
        },
        "ranking": ranking,
    }


def compute_critical_slice_metrics_v3b(
    df_split: pd.DataFrame,
    y_true: np.ndarray,
    y_prob: np.ndarray,
    threshold: float = DEFAULT_THRESHOLD,
) -> Dict[str, Any]:
    rel_slack = (
        df_split["delivery_deadline_slack_hours"]
        / np.maximum(df_split["estimated_return_duration_hours"], 1.0)
    )
    w = df_split["weight_utilization_ratio"]
    v = df_split["volume_utilization_ratio"]
    u_max = np.maximum(w, v)
    u_imb = np.abs(w - v)
    dur = df_split["estimated_return_duration_hours"]
    turn = df_split["turnaround_time_hours"]
    slack = df_split["delivery_deadline_slack_hours"]
    insp = df_split["vehicle_inspection_status"]

    masks = {
        "tight_rel_slack_0_25": (rel_slack < 0.25).to_numpy(),
        "very_tight_slack_0_5h": (slack < 0.5).to_numpy(),
        "ultra_low_fill_0_12": ((w < 0.12) | (v < 0.12)).to_numpy(),
        "near_full_95": (u_max >= 0.95).to_numpy(),
        "long_turnaround_24_72h": ((turn >= 24.0) & (turn <= 72.0)).to_numpy(),
        "insp_needs_attention": (insp == "needs_attention").to_numpy(),
        "needs_attn_and_long_or_heavy": ((insp == "needs_attention") & ((dur >= 20.0) | (u_max >= 0.85))).to_numpy(),
        "tight_slack_and_short_turn": ((rel_slack < 0.25) & (turn <= 2.5)).to_numpy(),
        "severe_imbalance_50": (u_imb >= 0.50).to_numpy(),
        "pickup_buffer_2h": (np.abs(df_split["pickup_to_departure_buffer_hours"] - 2.0) < 1e-6).to_numpy(),
    }

    groups = df_split["scenario_group_id"].to_numpy()
    results: Dict[str, Any] = {}
    for sname, mask in masks.items():
        n_rows = int(np.sum(mask))
        if n_rows == 0:
            results[sname] = {"row_count": 0, "warning": "Insufficient samples (0 rows)"}
            continue
        metrics = evaluate_predictions(y_true[mask], y_prob[mask], groups[mask], threshold=threshold)
        flags: List[str] = []
        if n_rows < 80:
            flags.append(f"Low sample count ({n_rows} < 80)")
        if metrics["ece"] > 0.08:
            flags.append(f"Elevated subgroup calibration gap (ECE={metrics['ece']})")
        if flags:
            metrics["diagnostic_notes"] = flags
        results[sname] = metrics
    return results


def run_counterfactual_checks_v3b(pipeline: Pipeline) -> Dict[str, Any]:
    """Comprehensive behavioral counterfactual checks (scores in [0,1], finite, domain sanity)."""

    def score_many(rows_list: List[Dict[str, Any]]) -> List[float]:
        base = {
            "weight_utilization_ratio": 0.68,
            "volume_utilization_ratio": 0.68,
            "turnaround_time_hours": 6.0,
            "pickup_to_departure_buffer_hours": 2.0,
            "estimated_return_duration_hours": 10.0,
            "delivery_deadline_slack_hours": 12.0,
            "has_vehicle_preference": 1,
            "vehicle_inspection_status": "fit",
        }
        payload = []
        for overrides in rows_list:
            item = dict(base)
            item.update(overrides)
            payload.append(item)
        probs = pipeline.predict_proba(pd.DataFrame(payload, columns=RAW_INPUT_FEATURES_V3B))[:, 1]
        assert np.all(np.isfinite(probs)), "Non-finite counterfactual prediction encountered"
        assert np.all((probs >= 0.0) & (probs <= 1.0)), "Counterfactual score outside [0, 1]"
        return [round(float(p), 6) for p in probs]

    # 1. Deadline slack sweep (short 4h & long 30h)
    s_d10 = score_many([
        {"delivery_deadline_slack_hours": 0.05},
        {"delivery_deadline_slack_hours": 0.50},
        {"delivery_deadline_slack_hours": 2.00},
        {"delivery_deadline_slack_hours": 12.00},
        {"delivery_deadline_slack_hours": 48.00},
    ])
    s_d30 = score_many([
        {"estimated_return_duration_hours": 30.0, "delivery_deadline_slack_hours": 0.05},
        {"estimated_return_duration_hours": 30.0, "delivery_deadline_slack_hours": 2.00},
        {"estimated_return_duration_hours": 30.0, "delivery_deadline_slack_hours": 24.00},
    ])
    chk_deadline_up = (s_d10[0] < s_d10[2] < s_d10[3]) and (s_d30[0] < s_d30[1] < s_d30[2])
    chk_tight_penalized = s_d30[0] < 0.35

    # 2. Extreme utilization inverted-U & near-full margin squeeze
    s_util = score_many([
        {"weight_utilization_ratio": 0.04, "volume_utilization_ratio": 0.04},
        {"weight_utilization_ratio": 0.70, "volume_utilization_ratio": 0.70},
        {"weight_utilization_ratio": 0.95, "volume_utilization_ratio": 0.95},
        {"weight_utilization_ratio": 0.99, "volume_utilization_ratio": 0.99},
    ])
    chk_util = (s_util[1] > s_util[0]) and (s_util[1] > s_util[2] >= s_util[3]) and ((s_util[1] - s_util[3]) >= 0.15)

    # 3. Turnaround up to 72h (must avoid V3A frozen ~0.727 high score)
    s_turn = score_many([
        {"turnaround_time_hours": 1.0, "pickup_to_departure_buffer_hours": 1.0},
        {"turnaround_time_hours": 6.0},
        {"turnaround_time_hours": 24.0},
        {"turnaround_time_hours": 36.0},
        {"turnaround_time_hours": 48.0},
        {"turnaround_time_hours": 72.0},
    ])
    chk_turn = (s_turn[1] > s_turn[0]) and (s_turn[1] > s_turn[2] > s_turn[3] > s_turn[4] > s_turn[5]) and (s_turn[5] < 0.25)

    # 4. Inspection penalty (both at ideal high-logit baseline and moderate trip baseline)
    s_insp = score_many([
        {"vehicle_inspection_status": "fit"},
        {"vehicle_inspection_status": "unknown"},
        {"vehicle_inspection_status": "needs_attention"},
        {"vehicle_inspection_status": "needs_attention", "estimated_return_duration_hours": 28.0, "weight_utilization_ratio": 0.96, "volume_utilization_ratio": 0.94},
    ])
    s_insp_mod = score_many([
        {"weight_utilization_ratio": 0.50, "volume_utilization_ratio": 0.50, "turnaround_time_hours": 14.0, "delivery_deadline_slack_hours": 3.5, "vehicle_inspection_status": "fit"},
        {"weight_utilization_ratio": 0.50, "volume_utilization_ratio": 0.50, "turnaround_time_hours": 14.0, "delivery_deadline_slack_hours": 3.5, "vehicle_inspection_status": "unknown"},
        {"weight_utilization_ratio": 0.50, "volume_utilization_ratio": 0.50, "turnaround_time_hours": 14.0, "delivery_deadline_slack_hours": 3.5, "vehicle_inspection_status": "needs_attention"},
    ])
    chk_insp = (
        (s_insp[0] > s_insp[1] > s_insp[2])
        and ((s_insp[0] - s_insp[2]) >= 0.06)
        and (s_insp[3] < 0.30)
        and (s_insp_mod[0] > s_insp_mod[1] > s_insp_mod[2])
        and ((s_insp_mod[0] - s_insp_mod[2]) >= 0.20)
    )

    # 5. Severe weight-volume imbalance
    s_imb = score_many([
        {"weight_utilization_ratio": 0.50, "volume_utilization_ratio": 0.50},
        {"weight_utilization_ratio": 0.92, "volume_utilization_ratio": 0.10},
        {"weight_utilization_ratio": 0.10, "volume_utilization_ratio": 0.92},
    ])
    chk_imb = (s_imb[0] > s_imb[1]) and (s_imb[0] > s_imb[2])

    # 6. Compound hazards < isolated baseline
    s_comp = score_many([
        {},  # baseline
        {"estimated_return_duration_hours": 24.0, "delivery_deadline_slack_hours": 0.3, "turnaround_time_hours": 1.2, "pickup_to_departure_buffer_hours": 0.6},
        {"weight_utilization_ratio": 0.97, "volume_utilization_ratio": 0.96, "vehicle_inspection_status": "needs_attention"},
        {"turnaround_time_hours": 48.0, "delivery_deadline_slack_hours": 0.4, "estimated_return_duration_hours": 16.0},
    ])
    chk_comp = (s_comp[1] < 0.25) and (s_comp[2] < 0.30) and (s_comp[3] < 0.25)

    checks = {
        "deadline_slack_monotonic_and_tight_penalized": {
            "passed": bool(chk_deadline_up and chk_tight_penalized),
            "d10_scores_0.05_0.5_2_12_48h": s_d10,
            "d30_scores_0.05_2_24h": s_d30,
        },
        "utilization_inverted_u_and_extreme_99_penalty": {
            "passed": bool(chk_util),
            "scores_0.04_0.70_0.95_0.99": s_util,
        },
        "turnaround_inverted_u_and_72h_decay": {
            "passed": bool(chk_turn),
            "scores_1_6_24_36_48_72h": s_turn,
        },
        "inspection_ordering_and_needs_attention_penalty": {
            "passed": bool(chk_insp),
            "scores_ideal_fit_unk_na_naCompound": s_insp,
            "scores_moderate_fit_unk_na": s_insp_mod,
        },
        "weight_volume_imbalance_penalty": {
            "passed": bool(chk_imb),
            "scores_bal0.50_skewW0.92_skewV0.92": s_imb,
        },
        "compound_risk_penalties": {
            "passed": bool(chk_comp),
            "scores_base_tightRush_nearFullNA_longTurnTight": s_comp,
        },
    }
    checks["all_passed"] = all(v["passed"] for v in checks.values())
    return checks


def evaluate_group_cv_config(
    family: str,
    params: Dict[str, Any],
    X_train: pd.DataFrame,
    y_train: np.ndarray,
    groups_train: np.ndarray,
    cv_splits: List[Tuple[np.ndarray, np.ndarray]],
) -> Dict[str, float]:
    fold_pr: List[float] = []
    fold_roc: List[float] = []
    fold_ndcg: List[float] = []
    fold_brier: List[float] = []
    fold_logloss: List[float] = []

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for tr_idx, va_idx in cv_splits:
            assert set(groups_train[tr_idx]).isdisjoint(set(groups_train[va_idx])), "Group leaked in CV fold!"
            pipe = build_full_v3b_pipeline(family, params, calibration_method="none")
            pipe.fit(X_train.iloc[tr_idx], y_train[tr_idx])
            probs = pipe.predict_proba(X_train.iloc[va_idx])[:, 1]
            m = evaluate_predictions(y_train[va_idx], probs, groups_train[va_idx], DEFAULT_THRESHOLD)
            fold_pr.append(m["pr_auc"])
            fold_roc.append(m["roc_auc"])
            fold_ndcg.append(m["ranking"]["ndcg_at_3"])
            fold_brier.append(m["brier_score"])
            fold_logloss.append(m["log_loss"])

    return {
        "cv_pr_auc_mean": round(float(np.mean(fold_pr)), 4),
        "cv_pr_auc_std": round(float(np.std(fold_pr)), 4),
        "cv_roc_auc_mean": round(float(np.mean(fold_roc)), 4),
        "cv_ndcg_at_3_mean": round(float(np.mean(fold_ndcg)), 4),
        "cv_brier_mean": round(float(np.mean(fold_brier)), 4),
        "cv_log_loss_mean": round(float(np.mean(fold_logloss)), 4),
    }


def compute_observed_bounds(train_val_df: pd.DataFrame) -> Tuple[Dict[str, Dict[str, float]], Dict[str, List[str]]]:
    feature_ranges: Dict[str, Dict[str, float]] = {}
    for col in CONTINUOUS_OOD_FEATURES:
        arr = train_val_df[col].astype(float).to_numpy()
        feature_ranges[col] = {
            "min": round(float(np.min(arr)), 6),
            "max": round(float(np.max(arr)), 6),
            "p1": round(float(np.percentile(arr, 1)), 6),
            "p99": round(float(np.percentile(arr, 99)), 6),
        }
    feature_ranges["has_vehicle_preference"] = {
        "min": float(train_val_df["has_vehicle_preference"].min()),
        "max": float(train_val_df["has_vehicle_preference"].max()),
        "p1": 0.0,
        "p99": 1.0,
    }
    cat_values = {
        "vehicle_inspection_status": sorted(
            str(x) for x in train_val_df["vehicle_inspection_status"].dropna().unique()
        )
    }
    return feature_ranges, cat_values


def compute_perm_importance(pipeline: Pipeline, X_val: pd.DataFrame, y_val: np.ndarray) -> List[Dict[str, Any]]:
    perm = permutation_importance(
        pipeline,
        X_val,
        y_val,
        scoring="average_precision",
        n_repeats=5,
        random_state=RANDOM_SEED,
        n_jobs=1,
    )
    items = [
        {
            "feature": col,
            "pr_auc_drop_mean": round(float(perm.importances_mean[idx]), 6),
            "pr_auc_drop_std": round(float(perm.importances_std[idx]), 6),
        }
        for idx, col in enumerate(RAW_INPUT_FEATURES_V3B)
    ]
    items.sort(key=lambda x: x["pr_auc_drop_mean"], reverse=True)
    return items


def train_and_evaluate_v3b(data_dir: Path, models_dir: Path) -> Dict[str, Any]:
    # 1. Mandatory pre-training dataset validation
    eligible_csv = data_dir / "opportunity_eligible_v3b.csv"
    validation_report = validate_v3b(data_dir, verify_reproducibility=False)
    df = pd.read_csv(eligible_csv)

    for col in RAW_INPUT_FEATURES_V3B:
        assert col in df.columns and col not in FORBIDDEN_FEATURE_NAMES

    train_df = df[df["split"] == "train"].copy()
    val_df = df[df["split"] == "validation"].copy()
    test_df = df[df["split"] == "test"].copy()
    train_val_df = pd.concat([train_df, val_df], ignore_index=True)

    # Extra explicit group isolation guard
    tr_g, va_g, te_g = set(train_df["scenario_group_id"]), set(val_df["scenario_group_id"]), set(test_df["scenario_group_id"])
    assert tr_g.isdisjoint(va_g) and tr_g.isdisjoint(te_g) and va_g.isdisjoint(te_g)

    X_train, y_train = train_df[RAW_INPUT_FEATURES_V3B], train_df[TARGET_COLUMN].to_numpy()
    groups_train = train_df["scenario_group_id"].to_numpy()

    X_val, y_val = val_df[RAW_INPUT_FEATURES_V3B], val_df[TARGET_COLUMN].to_numpy()
    groups_val = val_df["scenario_group_id"].to_numpy()

    X_train_val, y_train_val = train_val_df[RAW_INPUT_FEATURES_V3B], train_val_df[TARGET_COLUMN].to_numpy()
    groups_train_val = train_val_df["scenario_group_id"].to_numpy()

    X_test, y_test = test_df[RAW_INPUT_FEATURES_V3B], test_df[TARGET_COLUMN].to_numpy()
    groups_test = test_df["scenario_group_id"].to_numpy()

    cv_splits_train = list(StratifiedGroupKFold(n_splits=N_CV_FOLDS).split(X_train, y_train, groups_train))
    cv_splits_train_val = list(StratifiedGroupKFold(n_splits=N_CV_FOLDS).split(X_train_val, y_train_val, groups_train_val))

    # Quantile knot stability audit on Train
    knot_stability = {str(k): inspect_quantile_knot_stability(X_train, k) for k in (7, 8, 9)}

    # Dummy baseline
    dummy_pipe = build_full_v3b_pipeline("dummy", {})
    dummy_pipe.fit(X_train_val, y_train_val)
    dummy_test_metrics = evaluate_predictions(y_test, dummy_pipe.predict_proba(X_test)[:, 1], groups_test, DEFAULT_THRESHOLD)

    # 2. Candidate model grids (Training CV only; constrained runtime)
    family_grids: Dict[str, List[Dict[str, Any]]] = {
        "logistic_regression_quantile_spline": [
            {"n_knots": k, "C": c}
            for k in (7, 8, 9)
            for c in (0.1, 0.5, 1.0)
        ],
        "hist_gradient_boosting": [
            {"max_depth": d, "learning_rate": 0.05, "min_samples_leaf": 30, "l2_regularization": l2, "max_iter": 250, "use_monotonic": mono}
            for d in (4, 6)
            for l2 in (0.5, 2.0)
            for mono in (False, True)
        ],
        "random_forest": [
            {"n_estimators": 150, "max_depth": d, "min_samples_leaf": leaf, "max_features": mf, "class_weight": None}
            for d in (10, 14)
            for leaf in (10, 20)
            for mf in ("sqrt", 0.5)
        ] + [
            {"n_estimators": 150, "max_depth": 14, "min_samples_leaf": 12, "max_features": 0.5, "class_weight": "balanced_subsample"}
        ],
    }

    cv_sweeps: Dict[str, List[Dict[str, Any]]] = {}
    best_family_params: Dict[str, Dict[str, Any]] = {}

    for family, grid in family_grids.items():
        sweep_rows: List[Dict[str, Any]] = []
        best_entry: Optional[Dict[str, Any]] = None
        for params in grid:
            cv_res = evaluate_group_cv_config(family, params, X_train, y_train, groups_train, cv_splits_train)
            entry = {"params": params, **cv_res}
            sweep_rows.append(entry)
            key = (cv_res["cv_pr_auc_mean"], cv_res["cv_ndcg_at_3_mean"], -cv_res["cv_brier_mean"])
            if best_entry is None or key > best_entry["_key"]:
                best_entry = {"_key": key, "params": params, "cv": cv_res}
        assert best_entry is not None
        cv_sweeps[family] = sweep_rows
        best_family_params[family] = best_entry

    # 3. Validation model + calibration comparison + Validation counterfactual gate
    validation_board: List[Dict[str, Any]] = []
    train_only_uncalibrated: Dict[str, Pipeline] = {}

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for family, best_info in best_family_params.items():
            params = best_info["params"]
            for cal_method in ("none", "sigmoid", "isotonic"):
                pipe = build_full_v3b_pipeline(
                    family,
                    params,
                    calibration_method=cal_method,
                    cv_splits=cv_splits_train if cal_method != "none" else None,
                )
                pipe.fit(X_train, y_train)
                if cal_method == "none":
                    train_only_uncalibrated[family] = pipe

                val_prob = pipe.predict_proba(X_val)[:, 1]
                val_m = evaluate_predictions(y_val, val_prob, groups_val, DEFAULT_THRESHOLD)
                val_slices = compute_critical_slice_metrics_v3b(val_df, y_val, val_prob, DEFAULT_THRESHOLD)
                cf_res = run_counterfactual_checks_v3b(pipe)

                worst_slice_ece = max(
                    (s["ece"] for s in val_slices.values() if isinstance(s, dict) and "ece" in s),
                    default=1.0,
                )

                validation_board.append(
                    {
                        "family": family,
                        "calibration_method": cal_method,
                        "params": params,
                        "counterfactuals_passed": cf_res["all_passed"],
                        "counterfactual_details": cf_res,
                        "val_pr_auc": val_m["pr_auc"],
                        "val_roc_auc": val_m["roc_auc"],
                        "val_f1_at_0_5": val_m["f1_score"],
                        "val_precision": val_m["precision"],
                        "val_recall": val_m["recall"],
                        "val_ndcg_at_3": val_m["ranking"]["ndcg_at_3"],
                        "val_precision_at_3_relevant": val_m["ranking"]["precision_at_3_relevant_groups"],
                        "val_brier_score": val_m["brier_score"],
                        "val_log_loss": val_m["log_loss"],
                        "val_ece": val_m["ece"],
                        "val_mce": val_m["mce"],
                        "val_worst_slice_ece": round(worst_slice_ece, 4),
                        "val_slice_summary": {
                            sname: {
                                "row_count": sv["row_count"],
                                "pr_auc": sv.get("pr_auc"),
                                "ece": sv.get("ece"),
                                "brier_score": sv.get("brier_score"),
                            }
                            for sname, sv in val_slices.items()
                        },
                    }
                )

    # Strict Model Selection Policy (Validation ONLY, zero test leakage)
    passing_candidates = [r for r in validation_board if r["counterfactuals_passed"]]
    if not passing_candidates:
        raise RuntimeError(
            "V3B MODEL SELECTION FAILED: Zero candidate pipelines passed all mandatory Validation counterfactual gates."
        )

    # First identify best family among counterfactual-passing candidates by PR-AUC + NDCG@3 + calibration
    best_passing = max(
        passing_candidates,
        key=lambda r: (
            r["val_pr_auc"],
            r["val_ndcg_at_3"],
            -r["val_brier_score"],
            -r["val_worst_slice_ece"],
        ),
    )
    winning_family = best_passing["family"]

    # Among calibration variants of the winning family that pass counterfactuals and stay within 0.002 PR-AUC,
    # pick the lowest Brier / ECE / worst-slice ECE (avoiding unstable overfitting in isotonic).
    fam_passing = [r for r in passing_candidates if r["family"] == winning_family]
    max_fam_pr = max(r["val_pr_auc"] for r in fam_passing)
    eligible_cal = [r for r in fam_passing if r["val_pr_auc"] >= max_fam_pr - 0.002]
    winner_val_cfg = min(
        eligible_cal,
        key=lambda r: (r["val_brier_score"], r["val_ece"], r["val_worst_slice_ece"], r["val_log_loss"]),
    )
    winning_calibration = winner_val_cfg["calibration_method"]

    # Validation permutation importance across candidate base models
    perm_importance = {
        family: compute_perm_importance(pipe, X_val, y_val)
        for family, pipe in train_only_uncalibrated.items()
    }

    # 4. Frozen Refit on Train + Validation & ONE-TIME Held-Out Test Evaluation
    family_display_names = {
        "logistic_regression_quantile_spline": "LogisticRegression",
        "hist_gradient_boosting": "HistGradientBoostingClassifier",
        "random_forest": "RandomForestClassifier",
    }

    final_pipelines: Dict[str, Pipeline] = {}
    final_test_metrics: Dict[str, Dict[str, Any]] = {}
    final_test_slices: Dict[str, Dict[str, Any]] = {}

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for family, best_info in best_family_params.items():
            # Winner uses selected calibration; other families record their best passing calibration on validation
            if family == winning_family:
                cal_for_fam = winning_calibration
            else:
                alt_cals = [r for r in passing_candidates if r["family"] == family]
                if alt_cals:
                    cal_for_fam = max(alt_cals, key=lambda r: (r["val_pr_auc"], -r["val_brier_score"]))["calibration_method"]
                else:
                    cal_for_fam = "sigmoid"

            pipe_final = build_full_v3b_pipeline(
                family,
                best_info["params"],
                calibration_method=cal_for_fam,
                cv_splits=cv_splits_train_val if cal_for_fam != "none" else None,
            )
            pipe_final.fit(X_train_val, y_train_val)
            final_pipelines[family] = pipe_final

            test_prob = pipe_final.predict_proba(X_test)[:, 1]
            final_test_metrics[family] = evaluate_predictions(y_test, test_prob, groups_test, DEFAULT_THRESHOLD)
            final_test_slices[family] = compute_critical_slice_metrics_v3b(test_df, y_test, test_prob, DEFAULT_THRESHOLD)

    winner_pipeline = final_pipelines[winning_family]
    winner_test_metrics = final_test_metrics[winning_family]
    winner_test_slices = final_test_slices[winning_family]
    winner_post_refit_cf = run_counterfactual_checks_v3b(winner_pipeline)

    # Reference evaluation of frozen V3A model on the V3B Test split (explicitly annotated as cross-domain reference)
    v3a_reference: Optional[Dict[str, Any]] = None
    v3a_path = models_dir / "opportunity_model_v3.joblib"
    if v3a_path.is_file():
        v3a_pipe = joblib.load(v3a_path)
        v3a_prob = v3a_pipe.predict_proba(X_test)[:, 1]
        v3a_eval = evaluate_predictions(y_test, v3a_prob, groups_test, DEFAULT_THRESHOLD)
        v3a_slices = compute_critical_slice_metrics_v3b(test_df, y_test, v3a_prob, DEFAULT_THRESHOLD)
        v3a_reference = {
            "note": "Reference evaluation of frozen V3A (trained on <=36h turnaround domain) on V3B Test set (up to 72h).",
            "overall": {k: v for k, v in v3a_eval.items() if k != "calibration_bins"},
            "critical_slices": {
                sname: {
                    "row_count": sv["row_count"],
                    "pr_auc": sv.get("pr_auc"),
                    "roc_auc": sv.get("roc_auc"),
                    "brier_score": sv.get("brier_score"),
                    "ece": sv.get("ece"),
                }
                for sname, sv in v3a_slices.items()
            },
        }

    # 5. Save V3B Artifacts Separately & Compute SHA-256 Post-Save
    models_dir.mkdir(parents=True, exist_ok=True)
    winner_path = models_dir / "opportunity_model_v3b.joblib"
    joblib.dump(winner_pipeline, winner_path)
    recommended_model_sha256 = compute_file_sha256(winner_path)

    base_type_name = family_display_names[winning_family]
    recommended_model_type = (
        base_type_name if winning_calibration == "none" else f"{base_type_name} ({winning_calibration}_calibrated)"
    )

    feature_ranges, cat_values = compute_observed_bounds(train_val_df)
    trained_at_utc = datetime.now(timezone.utc).isoformat()

    model_metadata = {
        "model_name": "nexus_opportunity_engine_v3b",
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "feature_engineering_version": FEATURE_ENGINEERING_VERSION_V3B,
        "recommended_model_type": recommended_model_type,
        "base_model_type": base_type_name,
        "selected_family": winning_family,
        "calibration_method": winning_calibration,
        "target_column": TARGET_COLUMN,
        "target_semantics": TARGET_SEMANTICS,
        "output_score_name": "opportunity_suitability_score",
        "training_seed": RANDOM_SEED,
        "trained_at": trained_at_utc,
        "cv_strategy": f"StratifiedGroupKFold(n_splits={N_CV_FOLDS}, group='scenario_group_id')",
        "score_disclaimer": (
            "opportunity_suitability_score represents simulated_operational_suitability learned from "
            "Synthetic Dataset V3B (18,000 eligible samples); NOT real booking probability, NOT customer "
            "acceptance probability, NOT actual financial profit, and NOT real-world success probability."
        ),
        "feature_columns": RAW_INPUT_FEATURES_V3B,
        "derived_features_inside_pipeline": [
            c for c in ALL_PIPELINE_NUMERIC_FEATURES_V3B if c not in RAW_INPUT_FEATURES_V3B
        ],
        "numeric_features": ALL_PIPELINE_NUMERIC_FEATURES_V3B,
        "categorical_features": ALL_PIPELINE_CATEGORICAL_FEATURES_V3B,
        "preprocessing_summary": {
            "feature_engineering": f"DerivedOpportunityFeaturesV3B@{FEATURE_ENGINEERING_VERSION_V3B}",
            "quantile_spline_knotting": "Separated dense continuous features from binary & 2.0h-mode pickup buffer",
            "calibration": winning_calibration,
            "group_cv_folds": N_CV_FOLDS,
        },
        "feature_observed_ranges": feature_ranges,
        "categorical_observed_values": cat_values,
        "selected_hyperparameters": best_family_params[winning_family]["params"],
        "thresholds": {
            "default_operational_threshold": DEFAULT_THRESHOLD,
        },
        "splits": {
            "train_rows": int(len(train_df)),
            "validation_rows": int(len(val_df)),
            "test_rows": int(len(test_df)),
            "train_plus_validation_rows": int(len(train_val_df)),
            "group_column": "scenario_group_id",
        },
        "artifacts": {
            "recommended_model_file": winner_path.name,
            "training_metrics_file": "training_metrics_v3b.json",
            "feature_importance_file": "feature_importance_v3b.json",
        },
        "recommended_model_sha256": recommended_model_sha256,
        "test_summary": {
            "roc_auc": winner_test_metrics["roc_auc"],
            "pr_auc": winner_test_metrics["pr_auc"],
            "precision": winner_test_metrics["precision"],
            "recall": winner_test_metrics["recall"],
            "f1_score_at_0_5": winner_test_metrics["f1_score"],
            "precision_at_3_relevant_groups": winner_test_metrics["ranking"]["precision_at_3_relevant_groups"],
            "ndcg_at_3": winner_test_metrics["ranking"]["ndcg_at_3"],
            "brier_score": winner_test_metrics["brier_score"],
            "log_loss": winner_test_metrics["log_loss"],
            "ece": winner_test_metrics["ece"],
            "mce": winner_test_metrics["mce"],
        },
        "slice_test_summary": {
            sname: {
                "row_count": sv["row_count"],
                "pr_auc": sv.get("pr_auc"),
                "roc_auc": sv.get("roc_auc"),
                "f1_score": sv.get("f1_score"),
                "brier_score": sv.get("brier_score"),
                "ece": sv.get("ece"),
                "mce": sv.get("mce"),
                "ndcg_at_3": sv.get("ranking", {}).get("ndcg_at_3"),
                **({"diagnostic_notes": sv["diagnostic_notes"]} if "diagnostic_notes" in sv else {}),
            }
            for sname, sv in winner_test_slices.items()
        },
    }

    training_metrics = {
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "trained_at": trained_at_utc,
        "recommended_model_sha256": recommended_model_sha256,
        "dataset_validation_summary": validation_report,
        "quantile_knot_stability_audit": knot_stability,
        "group_cv_config_selection": {
            "cv_strategy": model_metadata["cv_strategy"],
            "selection_rule": "CV mean PR-AUC primary, CV mean NDCG@3 tie-break, -Brier secondary",
            "sweeps": cv_sweeps,
            "selected_per_family": {
                fam: {"params": info["params"], "cv_metrics": info["cv"]}
                for fam, info in best_family_params.items()
            },
        },
        "validation_board": validation_board,
        "selected_winner": {
            "family": winning_family,
            "model_type": recommended_model_type,
            "calibration_method": winning_calibration,
            "hyperparameters": best_family_params[winning_family]["params"],
            "validation_summary": {
                k: v for k, v in winner_val_cfg.items() if k not in ("counterfactual_details", "val_slice_summary")
            },
        },
        "test_evaluation": {
            "dummy_prior": dummy_test_metrics,
            **final_test_metrics,
        },
        "test_slices": final_test_slices,
        "v3a_cross_domain_reference": v3a_reference,
        "winner_post_refit_counterfactuals": winner_post_refit_cf,
    }

    feature_importance_doc = {
        "model_version": MODEL_VERSION,
        "recommended_model_type": recommended_model_type,
        "validation_permutation_importance_pr_auc_8_raw_inputs": perm_importance,
    }

    (models_dir / "model_metadata_v3b.json").write_text(json.dumps(model_metadata, indent=2), encoding="utf-8")
    (models_dir / "training_metrics_v3b.json").write_text(json.dumps(training_metrics, indent=2), encoding="utf-8")
    (models_dir / "feature_importance_v3b.json").write_text(json.dumps(feature_importance_doc, indent=2), encoding="utf-8")

    return {
        "winner_family": winning_family,
        "winner_type": recommended_model_type,
        "calibration": winning_calibration,
        "recommended_model_sha256": recommended_model_sha256,
        "winner_test_summary": model_metadata["test_summary"],
        "winner_calibration_bins": winner_test_metrics["calibration_bins"],
        "winner_slice_summary": model_metadata["slice_test_summary"],
        "counterfactuals_passed": winner_post_refit_cf["all_passed"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Nexus Opportunity Engine V3B models")
    parser.add_argument("--data-dir", type=Path, default=AI_ENGINE_ROOT / "data" / "generated")
    parser.add_argument("--models-dir", type=Path, default=AI_ENGINE_ROOT / "models")
    args = parser.parse_args()

    summary = train_and_evaluate_v3b(args.data_dir, args.models_dir)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
