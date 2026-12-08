#!/usr/bin/env python3
"""Nexus Opportunity Engine V3A — Group-CV Model Selection, Calibration, Slice & Counterfactual Evaluation.

Strict discipline:
- Validates V3A dataset first via validate_synthetic_dataset_v3.validate_v3.
- Derived features (relative_deadline_slack, utilization_mean, utilization_imbalance,
  max_utilization_ratio) live inside the sklearn Pipeline via DerivedOpportunityFeaturesV3
  so the external 8-feature Express/FastAPI contract remains identical.
- Uses 5-fold StratifiedGroupKFold (grouped by scenario_group_id) on Train to select
  hyperparameters for LogisticRegression (Spline), RandomForest, and HistGradientBoosting.
- Compares None vs Sigmoid vs Isotonic calibration on untouched Validation set (never Test).
- Refits final model on Train + Validation and evaluates ONCE on held-out Test set,
  including ECE/bin calibration, 5+ operational slices, and counterfactual sanity checks.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
import warnings
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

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

from app.services.feature_engineering_v3 import (  # noqa: E402
    ALL_PIPELINE_CATEGORICAL_FEATURES_V3,
    ALL_PIPELINE_NUMERIC_FEATURES_V3,
    DERIVED_NUMERIC_FEATURES_V3,
    RAW_INPUT_FEATURES_V3,
    DerivedOpportunityFeaturesV3,
)
from validate_synthetic_dataset_v3 import validate_v3  # noqa: E402

MODEL_VERSION = "3.0.0"
DATASET_VERSION = "3.0.0"
RANDOM_SEED = 20261207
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


def compute_file_sha256(file_path: Path) -> str:
    """Compute SHA-256 hex digest of a saved model artifact."""
    digest = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _make_preprocessor(use_spline_scaling: bool) -> ColumnTransformer:
    if use_spline_scaling:
        num_steps = [
            ("imputer", SimpleImputer(strategy="median")),
            ("spline", SplineTransformer(n_knots=5, degree=2, include_bias=False)),
            ("scaler", StandardScaler()),
        ]
    else:
        num_steps = [("imputer", SimpleImputer(strategy="median"))]

    return ColumnTransformer(
        transformers=[
            ("num", Pipeline(steps=num_steps), ALL_PIPELINE_NUMERIC_FEATURES_V3),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
                    ]
                ),
                ALL_PIPELINE_CATEGORICAL_FEATURES_V3,
            ),
        ],
        remainder="drop",
    )


def build_base_estimator_pipeline(
    family: str,
    params: Dict[str, Any],
) -> Pipeline:
    """Inner pipeline (preprocessor -> classifier) safe to wrap inside CalibratedClassifierCV."""
    if family == "dummy":
        return Pipeline(
            steps=[
                ("preprocessor", _make_preprocessor(use_spline_scaling=False)),
                ("estimator", DummyClassifier(strategy="prior", random_state=RANDOM_SEED)),
            ]
        )
    if family == "logistic_regression_spline":
        return Pipeline(
            steps=[
                ("preprocessor", _make_preprocessor(use_spline_scaling=True)),
                (
                    "estimator",
                    LogisticRegression(
                        C=params["C"],
                        max_iter=3000,
                        random_state=RANDOM_SEED,
                        solver="lbfgs",
                    ),
                ),
            ]
        )
    if family == "random_forest":
        return Pipeline(
            steps=[
                ("preprocessor", _make_preprocessor(use_spline_scaling=False)),
                (
                    "estimator",
                    RandomForestClassifier(
                        n_estimators=params.get("n_estimators", 250),
                        max_depth=params["max_depth"],
                        min_samples_leaf=params["min_samples_leaf"],
                        random_state=RANDOM_SEED,
                        n_jobs=1,
                    ),
                ),
            ]
        )
    if family == "hist_gradient_boosting":
        return Pipeline(
            steps=[
                ("preprocessor", _make_preprocessor(use_spline_scaling=False)),
                (
                    "estimator",
                    HistGradientBoostingClassifier(
                        max_depth=params["max_depth"],
                        learning_rate=params["learning_rate"],
                        min_samples_leaf=params["min_samples_leaf"],
                        max_iter=params.get("max_iter", 300),
                        random_state=RANDOM_SEED,
                    ),
                ),
            ]
        )
    raise ValueError(f"Unsupported model family: {family}")


def build_full_v3_pipeline(
    family: str,
    params: Dict[str, Any],
    *,
    calibration_method: str = "none",
    cv_splits: Optional[List[Tuple[np.ndarray, np.ndarray]]] = None,
) -> Pipeline:
    """Full V3 pipeline accepting exact 8 raw columns -> DerivedOpportunityFeaturesV3 -> classifier/calibrator."""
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
            ("feature_eng", DerivedOpportunityFeaturesV3()),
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

    return {
        "ece": round(ece, 4),
        "mce": round(mce, 4),
        "bins": bin_rows,
    }


def compute_group_ranking_metrics(
    group_ids: np.ndarray,
    y_true: np.ndarray,
    y_prob: np.ndarray,
    k: int = 3,
) -> Dict[str, Any]:
    df_rank = pd.DataFrame(
        {
            "group_id": group_ids,
            "y_true": y_true.astype(int),
            "y_prob": y_prob.astype(float),
        }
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
    y_pred = (y_prob >= threshold).astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    ranking = compute_group_ranking_metrics(group_ids, y_true, y_prob, k=3)
    cal = compute_calibration_report(y_true, y_prob, n_bins=10)
    has_both = len(np.unique(y_true)) > 1

    return {
        "row_count": int(len(y_true)),
        "positive_rate": round(float(np.mean(y_true)), 4) if len(y_true) > 0 else 0.0,
        "threshold": round(float(threshold), 4),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob)), 4) if has_both else 0.0,
        "pr_auc": round(float(average_precision_score(y_true, y_prob)), 4) if has_both else 0.0,
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "log_loss": round(float(log_loss(y_true, np.clip(y_prob, 1e-15, 1.0 - 1e-15), labels=[0, 1])), 4),
        "brier_score": round(float(brier_score_loss(y_true, y_prob)), 4),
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
            pipe = build_full_v3_pipeline(family, params, calibration_method="none")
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


def find_best_f1_threshold(y_true: np.ndarray, y_prob: np.ndarray) -> Tuple[float, float]:
    best_thresh = DEFAULT_THRESHOLD
    best_f1 = -1.0
    for cand in np.arange(0.25, 0.76, 0.01):
        preds = (y_prob >= cand).astype(int)
        score = float(f1_score(y_true, preds, zero_division=0))
        if score > best_f1:
            best_f1 = score
            best_thresh = float(cand)
    return round(best_thresh, 2), round(best_f1, 4)


def compute_slice_metrics_v3(
    test_df: pd.DataFrame,
    y_test: np.ndarray,
    y_prob: np.ndarray,
    threshold: float,
) -> Dict[str, Any]:
    rel_slack = (
        test_df["delivery_deadline_slack_hours"]
        / np.maximum(test_df["estimated_return_duration_hours"], 1.0)
    )
    masks = {
        "tight_rel_slack_0_25": (rel_slack < 0.25).to_numpy(),
        "ultra_low_fill": (
            (test_df["weight_utilization_ratio"] < 0.12)
            | (test_df["volume_utilization_ratio"] < 0.12)
        ).to_numpy(),
        "insp_needs_attention": (test_df["vehicle_inspection_status"] == "needs_attention").to_numpy(),
        "corridor_cross_island": (test_df["corridor_tier"] == "cross_island").to_numpy(),
        "pickup_buffer_2h": (np.abs(test_df["pickup_to_departure_buffer_hours"] - 2.0) < 1e-6).to_numpy(),
        "near_full": (
            (test_df["weight_utilization_ratio"] >= 0.85)
            | (test_df["volume_utilization_ratio"] >= 0.85)
        ).to_numpy(),
        "long_turnaround_14h": (test_df["turnaround_time_hours"] >= 14.0).to_numpy(),
    }

    groups = test_df["scenario_group_id"].to_numpy()
    results: Dict[str, Any] = {}
    for sname, mask in masks.items():
        n_rows = int(np.sum(mask))
        if n_rows == 0:
            results[sname] = {"row_count": 0, "warning": "Insufficient samples (0 rows)"}
            continue
        metrics = evaluate_predictions(y_test[mask], y_prob[mask], groups[mask], threshold=threshold)
        flags: List[str] = []
        if n_rows < 100:
            flags.append(f"Low sample count ({n_rows} < 100)")
        if metrics["pr_auc"] < 0.60:
            flags.append(f"Harder slice to predict (PR-AUC={metrics['pr_auc']})")
        if flags:
            metrics["diagnostic_notes"] = flags
        results[sname] = metrics
    return results


def run_counterfactual_checks(pipeline: Pipeline) -> Dict[str, Any]:
    """Verify domain monotonicity & inverted-U counterfactual behavior on trained V3 model."""

    def score_one(**overrides: Any) -> float:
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
        base.update(overrides)
        return round(float(pipeline.predict_proba(pd.DataFrame([base], columns=RAW_INPUT_FEATURES_V3))[:, 1][0]), 6)

    s_fit = score_one(vehicle_inspection_status="fit")
    s_unk = score_one(vehicle_inspection_status="unknown")
    s_attn = score_one(vehicle_inspection_status="needs_attention")
    chk_insp = (s_fit >= s_unk) and (s_unk > s_attn)

    s_u_low = score_one(weight_utilization_ratio=0.04, volume_utilization_ratio=0.05)
    s_u_mid = score_one(weight_utilization_ratio=0.70, volume_utilization_ratio=0.70)
    s_u_high = score_one(weight_utilization_ratio=0.98, volume_utilization_ratio=0.98)
    chk_util = (s_u_mid > s_u_low) and (s_u_mid > s_u_high)

    s_t_short = score_one(turnaround_time_hours=1.0, pickup_to_departure_buffer_hours=1.0)
    s_t_mid = score_one(turnaround_time_hours=6.0, pickup_to_departure_buffer_hours=2.0)
    s_t_long = score_one(turnaround_time_hours=32.0, pickup_to_departure_buffer_hours=2.0)
    chk_turn = (s_t_mid > s_t_short) and (s_t_mid > s_t_long)

    s_tight_slack = score_one(estimated_return_duration_hours=24.0, delivery_deadline_slack_hours=1.0)
    s_safe_slack = score_one(estimated_return_duration_hours=24.0, delivery_deadline_slack_hours=24.0)
    chk_slack = s_safe_slack > s_tight_slack

    s_balanced = score_one(weight_utilization_ratio=0.50, volume_utilization_ratio=0.50)
    s_skewed = score_one(weight_utilization_ratio=0.92, volume_utilization_ratio=0.08)
    chk_imb = s_balanced > s_skewed

    # Operational scenarios from Perusahaan A&B and C&D
    s_ab = score_one(
        weight_utilization_ratio=0.011111,
        volume_utilization_ratio=0.09,
        turnaround_time_hours=4.0,
        pickup_to_departure_buffer_hours=2.0,
        estimated_return_duration_hours=24.0,
        delivery_deadline_slack_hours=35.983333,
        has_vehicle_preference=1,
        vehicle_inspection_status="unknown",
    )
    s_cd = score_one(
        weight_utilization_ratio=0.666667,
        volume_utilization_ratio=0.666667,
        turnaround_time_hours=4.0,
        pickup_to_departure_buffer_hours=2.0,
        estimated_return_duration_hours=4.0,
        delivery_deadline_slack_hours=16.0,
        has_vehicle_preference=1,
        vehicle_inspection_status="unknown",
    )
    chk_scenarios = s_cd > s_ab

    checks = {
        "inspection_ordering_fit_ge_unknown_gt_needs_attention": {
            "passed": bool(chk_insp),
            "scores": {"fit": s_fit, "unknown": s_unk, "needs_attention": s_attn},
        },
        "utilization_inverted_u_0_70_gt_0_04_and_0_98": {
            "passed": bool(chk_util),
            "scores": {"u_0_04": s_u_low, "u_0_70": s_u_mid, "u_0_98": s_u_high},
        },
        "turnaround_inverted_u_6h_gt_1h_and_32h": {
            "passed": bool(chk_turn),
            "scores": {"t_1h": s_t_short, "t_6h": s_t_mid, "t_32h": s_t_long},
        },
        "deadline_slack_safe_gt_tight": {
            "passed": bool(chk_slack),
            "scores": {"slack_1h_on_24h": s_tight_slack, "slack_24h_on_24h": s_safe_slack},
        },
        "utilization_balance_preferred_over_skewed": {
            "passed": bool(chk_imb),
            "scores": {"balanced_0_50": s_balanced, "skewed_0_92_0_08": s_skewed},
        },
        "real_scenario_cd_well_filled_gt_ab_ultra_low": {
            "passed": bool(chk_scenarios),
            "scores": {"perusahaan_ab_ultra_low": s_ab, "perusahaan_cd_balanced": s_cd},
        },
    }
    checks["all_passed"] = all(v["passed"] for v in checks.values())
    return checks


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
        for idx, col in enumerate(RAW_INPUT_FEATURES_V3)
    ]
    items.sort(key=lambda x: x["pr_auc_drop_mean"], reverse=True)
    return items


def train_and_evaluate_v3(data_dir: Path, models_dir: Path) -> Dict[str, Any]:
    eligible_csv = data_dir / "opportunity_eligible_v3.csv"
    validation_report = validate_v3(data_dir)
    df = pd.read_csv(eligible_csv)

    train_df = df[df["split"] == "train"].copy()
    val_df = df[df["split"] == "validation"].copy()
    test_df = df[df["split"] == "test"].copy()
    train_val_df = pd.concat([train_df, val_df], ignore_index=True)

    X_train, y_train = train_df[RAW_INPUT_FEATURES_V3], train_df["opportunity_suitability"].to_numpy()
    train_groups = train_df["scenario_group_id"].to_numpy()

    X_val, y_val = val_df[RAW_INPUT_FEATURES_V3], val_df["opportunity_suitability"].to_numpy()
    val_groups = val_df["scenario_group_id"].to_numpy()

    X_train_val, y_train_val = (
        train_val_df[RAW_INPUT_FEATURES_V3],
        train_val_df["opportunity_suitability"].to_numpy(),
    )
    train_val_groups = train_val_df["scenario_group_id"].to_numpy()

    X_test, y_test = test_df[RAW_INPUT_FEATURES_V3], test_df["opportunity_suitability"].to_numpy()
    test_groups = test_df["scenario_group_id"].to_numpy()

    sgkf_train = StratifiedGroupKFold(n_splits=N_CV_FOLDS)
    cv_splits_train = list(sgkf_train.split(X_train, y_train, train_groups))

    sgkf_train_val = StratifiedGroupKFold(n_splits=N_CV_FOLDS)
    cv_splits_train_val = list(sgkf_train_val.split(X_train_val, y_train_val, train_val_groups))

    # 1. Dummy baseline
    dummy_pipe = build_full_v3_pipeline("dummy", {})
    dummy_pipe.fit(X_train_val, y_train_val)
    dummy_test_metrics = evaluate_predictions(
        y_test, dummy_pipe.predict_proba(X_test)[:, 1], test_groups, DEFAULT_THRESHOLD
    )

    # 2. Group-CV hyperparameter selection per model family (ONLY on Train, zero Test leakage)
    family_grids: Dict[str, List[Dict[str, Any]]] = {
        "logistic_regression_spline": [{"C": c} for c in (0.1, 1.0, 10.0)],
        "random_forest": [
            {"n_estimators": 250, "max_depth": d, "min_samples_leaf": leaf}
            for d in (10, 14, 18)
            for leaf in (5, 15, 30)
        ],
        "hist_gradient_boosting": [
            {"max_depth": d, "learning_rate": lr, "min_samples_leaf": leaf, "max_iter": 300}
            for d in (4, 6, 8)
            for lr in (0.05, 0.1)
            for leaf in (20, 40)
        ],
    }

    cv_sweeps: Dict[str, List[Dict[str, Any]]] = {}
    best_family_params: Dict[str, Dict[str, Any]] = {}

    for family, grid in family_grids.items():
        sweep_rows: List[Dict[str, Any]] = []
        best_entry: Optional[Dict[str, Any]] = None
        for params in grid:
            cv_res = evaluate_group_cv_config(
                family, params, X_train, y_train, train_groups, cv_splits_train
            )
            entry = {"params": params, **cv_res}
            sweep_rows.append(entry)
            key = (cv_res["cv_pr_auc_mean"], cv_res["cv_ndcg_at_3_mean"], -cv_res["cv_brier_mean"])
            if best_entry is None or key > best_entry["_key"]:
                best_entry = {"_key": key, "params": params, "cv": cv_res}
        assert best_entry is not None
        cv_sweeps[family] = sweep_rows
        best_family_params[family] = best_entry

    # 3. Calibration Comparison (None vs Sigmoid vs Isotonic) on untouched Validation set
    calibration_board: List[Dict[str, Any]] = []
    train_only_best_uncalibrated: Dict[str, Pipeline] = {}

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for family, best_info in best_family_params.items():
            params = best_info["params"]
            for cal_method in ("none", "sigmoid", "isotonic"):
                pipe = build_full_v3_pipeline(
                    family,
                    params,
                    calibration_method=cal_method,
                    cv_splits=cv_splits_train if cal_method != "none" else None,
                )
                pipe.fit(X_train, y_train)
                if cal_method == "none":
                    train_only_best_uncalibrated[family] = pipe
                val_prob = pipe.predict_proba(X_val)[:, 1]
                val_m = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
                opt_t, opt_f1 = find_best_f1_threshold(y_val, val_prob)
                calibration_board.append(
                    {
                        "family": family,
                        "calibration_method": cal_method,
                        "params": params,
                        "val_pr_auc": val_m["pr_auc"],
                        "val_roc_auc": val_m["roc_auc"],
                        "val_f1_at_0_5": val_m["f1_score"],
                        "val_f1_opt_threshold": opt_t,
                        "val_f1_opt_score": opt_f1,
                        "val_brier_score": val_m["brier_score"],
                        "val_log_loss": val_m["log_loss"],
                        "val_ece": val_m["ece"],
                        "val_mce": val_m["mce"],
                        "val_ndcg_at_3": val_m["ranking"]["ndcg_at_3"],
                        "val_precision_at_3_relevant": val_m["ranking"]["precision_at_3_relevant_groups"],
                        "val_metrics_full": val_m,
                    }
                )

    # Select winning family on Validation (primary PR-AUC, tie-break NDCG@3),
    # then select best calibration variant for that family preserving ranking/PR-AUC (within 0.002 PR-AUC) with lowest (Brier, ECE, LogLoss)
    best_family_row = max(
        calibration_board,
        key=lambda r: (r["val_pr_auc"], r["val_ndcg_at_3"], -r["val_brier_score"]),
    )
    winning_family = best_family_row["family"]
    family_cal_candidates = [r for r in calibration_board if r["family"] == winning_family]
    max_fam_pr = max(r["val_pr_auc"] for r in family_cal_candidates)
    eligible_cal = [r for r in family_cal_candidates if r["val_pr_auc"] >= max_fam_pr - 0.002]
    winner_val_cfg = min(
        eligible_cal,
        key=lambda r: (r["val_brier_score"], r["val_ece"], r["val_log_loss"], -r["val_pr_auc"]),
    )
    winning_calibration = winner_val_cfg["calibration_method"]

    # Permutation importance on Validation (train-only fitted base models, zero test leakage)
    perm_importance = {
        family: compute_perm_importance(pipe, X_val, y_val)
        for family, pipe in train_only_best_uncalibrated.items()
    }

    # 4. Final Refit per family on Train + Validation & ONE-TIME Evaluation on held-out Test
    family_display_names = {
        "logistic_regression_spline": "LogisticRegression",
        "random_forest": "RandomForestClassifier",
        "hist_gradient_boosting": "HistGradientBoostingClassifier",
    }

    final_family_pipelines: Dict[str, Pipeline] = {}
    final_test_metrics: Dict[str, Dict[str, Any]] = {}
    final_slice_metrics: Dict[str, Dict[str, Any]] = {}

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for family, best_info in best_family_params.items():
            # Winner uses selected calibration; companion family baselines also record chosen calibration if applicable
            cal_for_fam = winning_calibration if family == winning_family else "none"
            pipe_final = build_full_v3_pipeline(
                family,
                best_info["params"],
                calibration_method=cal_for_fam,
                cv_splits=cv_splits_train_val if cal_for_fam != "none" else None,
            )
            pipe_final.fit(X_train_val, y_train_val)
            final_family_pipelines[family] = pipe_final

            test_prob = pipe_final.predict_proba(X_test)[:, 1]
            final_test_metrics[family] = evaluate_predictions(
                y_test, test_prob, test_groups, DEFAULT_THRESHOLD
            )
            final_slice_metrics[family] = compute_slice_metrics_v3(
                test_df, y_test, test_prob, DEFAULT_THRESHOLD
            )

    winner_pipeline = final_family_pipelines[winning_family]
    winner_test_metrics = final_test_metrics[winning_family]
    winner_slices = final_slice_metrics[winning_family]
    counterfactual_report = run_counterfactual_checks(winner_pipeline)

    feature_ranges, cat_values = compute_observed_bounds(train_val_df)

    # 5. Save V3 artifacts separately
    models_dir.mkdir(parents=True, exist_ok=True)
    lr_path = models_dir / "logistic_regression_v3.joblib"
    rf_path = models_dir / "random_forest_v3.joblib"
    hgb_path = models_dir / "hist_gradient_boosting_v3.joblib"
    winner_path = models_dir / "opportunity_model_v3.joblib"

    joblib.dump(final_family_pipelines["logistic_regression_spline"], lr_path)
    joblib.dump(final_family_pipelines["random_forest"], rf_path)
    joblib.dump(final_family_pipelines["hist_gradient_boosting"], hgb_path)
    joblib.dump(winner_pipeline, winner_path)
    recommended_model_sha256 = compute_file_sha256(winner_path)

    base_type_name = family_display_names[winning_family]
    recommended_model_type = (
        f"{base_type_name}"
        if winning_calibration == "none"
        else f"{base_type_name} ({winning_calibration}_calibrated)"
    )

    model_metadata = {
        "model_name": "nexus_opportunity_engine_v3a",
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "recommended_model_type": recommended_model_type,
        "base_model_type": base_type_name,
        "selected_family": winning_family,
        "calibration_method": winning_calibration,
        "target_column": "opportunity_suitability",
        "output_score_name": "opportunity_suitability_score",
        "score_disclaimer": (
            "opportunity_suitability_score is a simulated backhaul suitability score learned from "
            "Synthetic Dataset V3A (15,000 eligible samples); NOT real booking probability and NOT "
            "profitability/margin."
        ),
        "feature_columns": RAW_INPUT_FEATURES_V3,
        "derived_features_inside_pipeline": DERIVED_NUMERIC_FEATURES_V3,
        "numeric_features": ALL_PIPELINE_NUMERIC_FEATURES_V3,
        "categorical_features": ALL_PIPELINE_CATEGORICAL_FEATURES_V3,
        "preprocessing_summary": {
            "feature_engineering": "DerivedOpportunityFeaturesV3 (in-pipeline, preserves 8-feature external contract)",
            "numeric_imputation": "SimpleImputer(strategy='median')",
            "categorical_encoding": "OneHotEncoder(handle_unknown='ignore', sparse_output=False)",
            "calibration": winning_calibration,
            "group_cv_folds": N_CV_FOLDS,
        },
        "feature_observed_ranges": feature_ranges,
        "categorical_observed_values": cat_values,
        "selected_hyperparameters": best_family_params[winning_family]["params"],
        "thresholds": {
            "default_operational_threshold": DEFAULT_THRESHOLD,
            "validation_f1_optimal_threshold": winner_val_cfg["val_f1_opt_threshold"],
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
            "logistic_regression_file": lr_path.name,
            "random_forest_file": rf_path.name,
            "hist_gradient_boosting_file": hgb_path.name,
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
            sname: (
                {
                    "row_count": svals["row_count"],
                    "pr_auc": svals["pr_auc"],
                    "roc_auc": svals["roc_auc"],
                    "f1_score": svals["f1_score"],
                    "brier_score": svals["brier_score"],
                    "ece": svals["ece"],
                    "ndcg_at_3": svals["ranking"]["ndcg_at_3"],
                    **({"diagnostic_notes": svals["diagnostic_notes"]} if "diagnostic_notes" in svals else {}),
                }
                if "pr_auc" in svals
                else svals
            )
            for sname, svals in winner_slices.items()
        },
    }

    training_metrics = {
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "dataset_validation_summary": validation_report,
        "group_cv_config_selection": {
            "cv_strategy": f"StratifiedGroupKFold(n_splits={N_CV_FOLDS}, group='scenario_group_id')",
            "selection_rule": "CV mean PR-AUC primary, CV mean NDCG@3 tie-break",
            "sweeps": cv_sweeps,
            "selected_per_family": {
                fam: {"params": info["params"], "cv_metrics": info["cv"]}
                for fam, info in best_family_params.items()
            },
        },
        "validation_calibration_comparison": [
            {k: v for k, v in row.items() if k != "val_metrics_full"}
            for row in calibration_board
        ],
        "selected_winner": {
            "family": winning_family,
            "model_type": recommended_model_type,
            "calibration_method": winning_calibration,
            "hyperparameters": best_family_params[winning_family]["params"],
        },
        "test_evaluation": {
            "dummy_prior": dummy_test_metrics,
            **final_test_metrics,
        },
        "test_slices": final_slice_metrics,
        "counterfactual_sanity_checks": counterfactual_report,
    }

    feature_importance_doc = {
        "model_version": MODEL_VERSION,
        "recommended_model_type": recommended_model_type,
        "validation_permutation_importance_pr_auc_8_raw_inputs": perm_importance,
    }

    (models_dir / "model_metadata_v3.json").write_text(
        json.dumps(model_metadata, indent=2), encoding="utf-8"
    )
    (models_dir / "training_metrics_v3.json").write_text(
        json.dumps(training_metrics, indent=2), encoding="utf-8"
    )
    (models_dir / "feature_importance_v3.json").write_text(
        json.dumps(feature_importance_doc, indent=2), encoding="utf-8"
    )

    return {
        "winner_family": winning_family,
        "winner_type": recommended_model_type,
        "calibration": winning_calibration,
        "validation_calibration_board": training_metrics["validation_calibration_comparison"],
        "winner_test_summary": model_metadata["test_summary"],
        "winner_calibration_bins": winner_test_metrics["calibration_bins"],
        "winner_slice_summary": model_metadata["slice_test_summary"],
        "counterfactual_sanity_checks": counterfactual_report,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Nexus Opportunity Engine V3A models")
    parser.add_argument("--data-dir", type=Path, default=AI_ENGINE_ROOT / "data" / "generated")
    parser.add_argument("--models-dir", type=Path, default=AI_ENGINE_ROOT / "models")
    args = parser.parse_args()

    summary = train_and_evaluate_v3(args.data_dir, args.models_dir)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
