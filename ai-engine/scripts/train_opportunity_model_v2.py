#!/usr/bin/env python3
"""Nexus Opportunity Engine V2 — Training, Validation, Slice Evaluation, and Artifact Export.

Trains and compares:
- DummyClassifier baseline (strategy='prior')
- LogisticRegression (linear & SplineTransformer non-linear basis)
- RandomForestClassifier
- HistGradientBoostingClassifier

Strict discipline:
- Validates V2 dataset before training via validate_synthetic_dataset_v2.validate_v2.
- Selects hyperparameters and thresholds ONLY on Validation (PR-AUC primary, NDCG@3 tie-break).
- Refits best candidate per model family on Train + Validation and evaluates ONCE on Test
  (overall + operational slices).
- Exports model_metadata_v2.json including observed training bounds (`feature_observed_ranges`
  and `categorical_observed_values`) for metadata-driven OOD warnings in FastAPI.
"""

from __future__ import annotations

import argparse
import json
import math
import warnings
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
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
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, SplineTransformer, StandardScaler

from validate_synthetic_dataset_v2 import validate_v2

MODEL_VERSION = "2.0.0"
DATASET_VERSION = "2.0.0"
RANDOM_SEED = 20261206
DEFAULT_THRESHOLD = 0.50

NUMERIC_FEATURES = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
]
CONTINUOUS_OOD_FEATURES = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
]
CATEGORICAL_FEATURES = ["vehicle_inspection_status"]
ALL_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def _build_ohe() -> OneHotEncoder:
    return OneHotEncoder(handle_unknown="ignore", sparse_output=False)


def build_dummy_pipeline() -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("num", SimpleImputer(strategy="median"), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("onehot", _build_ohe()),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )
    return Pipeline(
        steps=[
            ("preprocessor", preprocessor),
            ("classifier", DummyClassifier(strategy="prior", random_state=RANDOM_SEED)),
        ]
    )


def build_lr_pipeline(C_value: float, variant: str = "linear") -> Pipeline:
    if variant == "spline":
        num_steps = [
            ("imputer", SimpleImputer(strategy="median")),
            ("spline", SplineTransformer(n_knots=4, degree=2, include_bias=False)),
            ("scaler", StandardScaler()),
        ]
    else:
        num_steps = [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]

    preprocessor = ColumnTransformer(
        transformers=[
            ("num", Pipeline(steps=num_steps), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("onehot", _build_ohe()),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )
    classifier = LogisticRegression(
        C=C_value,
        max_iter=3000,
        random_state=RANDOM_SEED,
        solver="lbfgs",
    )
    return Pipeline(steps=[("preprocessor", preprocessor), ("classifier", classifier)])


def build_rf_pipeline(max_depth: int, min_samples_leaf: int) -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("num", Pipeline(steps=[("imputer", SimpleImputer(strategy="median"))]), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("onehot", _build_ohe()),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )
    classifier = RandomForestClassifier(
        n_estimators=300,
        max_depth=max_depth,
        min_samples_leaf=min_samples_leaf,
        random_state=RANDOM_SEED,
        n_jobs=1,
    )
    return Pipeline(steps=[("preprocessor", preprocessor), ("classifier", classifier)])


def build_hgb_pipeline(max_depth: int, learning_rate: float, min_samples_leaf: int) -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("num", Pipeline(steps=[("imputer", SimpleImputer(strategy="median"))]), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        ("onehot", _build_ohe()),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )
    classifier = HistGradientBoostingClassifier(
        max_depth=max_depth,
        learning_rate=learning_rate,
        min_samples_leaf=min_samples_leaf,
        max_iter=300,
        random_state=RANDOM_SEED,
    )
    return Pipeline(steps=[("preprocessor", preprocessor), ("classifier", classifier)])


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
    ndcgs_all: List[float] = []

    for _, grp in df_rank.groupby("group_id", sort=False):
        grp_sorted = grp.sort_values(by="y_prob", ascending=False, kind="mergesort")
        top_k_labels = grp_sorted["y_true"].iloc[:k].to_numpy()
        denom = min(k, len(grp_sorted))
        p_at_k = float(np.sum(top_k_labels) / denom) if denom > 0 else 0.0
        precisions_all.append(p_at_k)

        ideal_sorted = np.sort(grp["y_true"].to_numpy())[::-1][:k]
        dcg = sum(float(rel) / math.log2(rank + 2) for rank, rel in enumerate(top_k_labels))
        idcg = sum(float(rel) / math.log2(rank + 2) for rank, rel in enumerate(ideal_sorted))

        if idcg > 0:
            precisions_rel.append(p_at_k)
            ndcg = dcg / idcg
            ndcgs_rel.append(ndcg)
            ndcgs_all.append(ndcg)
        else:
            ndcgs_all.append(1.0)

    return {
        "total_groups": int(df_rank["group_id"].nunique()),
        "groups_with_positives": len(ndcgs_rel),
        f"precision_at_{k}_all_groups": round(float(np.mean(precisions_all)), 4) if precisions_all else 0.0,
        f"precision_at_{k}_relevant_groups": round(float(np.mean(precisions_rel)), 4) if precisions_rel else 0.0,
        f"ndcg_at_{k}": round(float(np.mean(ndcgs_rel)), 4) if ndcgs_rel else 0.0,
        f"ndcg_at_{k}_including_all_zero_groups": round(float(np.mean(ndcgs_all)), 4) if ndcgs_all else 0.0,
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
    roc = float(roc_auc_score(y_true, y_prob)) if len(np.unique(y_true)) > 1 else 0.0
    pr = float(average_precision_score(y_true, y_prob)) if len(np.unique(y_true)) > 1 else 0.0

    return {
        "row_count": int(len(y_true)),
        "positive_rate": round(float(np.mean(y_true)), 4) if len(y_true) > 0 else 0.0,
        "threshold": round(float(threshold), 4),
        "roc_auc": round(roc, 4),
        "pr_auc": round(pr, 4),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "log_loss": round(float(log_loss(y_true, np.clip(y_prob, 1e-15, 1.0 - 1e-15), labels=[0, 1])), 4),
        "brier_score": round(float(brier_score_loss(y_true, y_prob)), 4),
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


def compute_slice_metrics(
    test_df: pd.DataFrame,
    y_test: np.ndarray,
    y_prob: np.ndarray,
    threshold: float,
) -> Dict[str, Any]:
    """Evaluate model performance on required operational edge slices."""
    masks = {
        "ultra_low_fill": (
            (test_df["weight_utilization_ratio"] < 0.12)
            | (test_df["volume_utilization_ratio"] < 0.12)
        ).to_numpy(),
        "long_haul_20h": (test_df["estimated_return_duration_hours"] >= 20.0).to_numpy(),
        "near_full": (
            (test_df["weight_utilization_ratio"] >= 0.85)
            | (test_df["volume_utilization_ratio"] >= 0.85)
        ).to_numpy(),
        "long_turnaround_14h": (test_df["turnaround_time_hours"] >= 14.0).to_numpy(),
    }
    if "fleet_tier" in test_df.columns:
        masks["special_heavy"] = (test_df["fleet_tier"] == "special_heavy").to_numpy()

    slice_results: Dict[str, Any] = {}
    groups = test_df["scenario_group_id"].to_numpy()
    for slice_name, mask in masks.items():
        if int(np.sum(mask)) == 0:
            continue
        slice_results[slice_name] = evaluate_predictions(
            y_test[mask],
            y_prob[mask],
            groups[mask],
            threshold=threshold,
        )
    return slice_results


def compute_observed_bounds(train_val_df: pd.DataFrame) -> Tuple[Dict[str, Dict[str, float]], Dict[str, List[str]]]:
    """Compute exact min/max/percentiles from train+validation for metadata-driven OOD."""
    feature_ranges: Dict[str, Dict[str, float]] = {}
    for col in CONTINUOUS_OOD_FEATURES:
        arr = train_val_df[col].astype(float).to_numpy()
        feature_ranges[col] = {
            "min": round(float(np.min(arr)), 6),
            "max": round(float(np.max(arr)), 6),
            "p1": round(float(np.percentile(arr, 1)), 6),
            "p99": round(float(np.percentile(arr, 99)), 6),
        }
    # Boolean binary preference is bounded [0, 1]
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


def compute_perm_importance(
    pipeline: Pipeline,
    X_val: pd.DataFrame,
    y_val: np.ndarray,
) -> List[Dict[str, Any]]:
    perm = permutation_importance(
        pipeline,
        X_val,
        y_val,
        scoring="average_precision",
        n_repeats=5,
        random_state=RANDOM_SEED,
        n_jobs=1,
    )
    items = []
    for idx, col in enumerate(ALL_FEATURES):
        items.append(
            {
                "feature": col,
                "pr_auc_drop_mean": round(float(perm.importances_mean[idx]), 6),
                "pr_auc_drop_std": round(float(perm.importances_std[idx]), 6),
            }
        )
    items.sort(key=lambda x: x["pr_auc_drop_mean"], reverse=True)
    return items


def train_and_evaluate_v2(data_dir: Path, models_dir: Path) -> Dict[str, Any]:
    eligible_csv = data_dir / "opportunity_eligible_v2.csv"

    validation_report = validate_v2(data_dir)
    df = pd.read_csv(eligible_csv)

    train_df = df[df["split"] == "train"].copy()
    val_df = df[df["split"] == "validation"].copy()
    test_df = df[df["split"] == "test"].copy()
    train_val_df = pd.concat([train_df, val_df], ignore_index=True)

    X_train, y_train = train_df[ALL_FEATURES], train_df["opportunity_suitability"].to_numpy()
    X_val, y_val = val_df[ALL_FEATURES], val_df["opportunity_suitability"].to_numpy()
    val_groups = val_df["scenario_group_id"].to_numpy()

    X_train_val, y_train_val = train_val_df[ALL_FEATURES], train_val_df["opportunity_suitability"].to_numpy()
    X_test, y_test = test_df[ALL_FEATURES], test_df["opportunity_suitability"].to_numpy()
    test_groups = test_df["scenario_group_id"].to_numpy()

    # 1. Dummy Baseline
    dummy_val_pipe = build_dummy_pipeline()
    dummy_val_pipe.fit(X_train, y_train)
    dummy_val_prob = dummy_val_pipe.predict_proba(X_val)[:, 1]
    dummy_val_metrics = evaluate_predictions(y_val, dummy_val_prob, val_groups, DEFAULT_THRESHOLD)

    dummy_final = build_dummy_pipeline()
    dummy_final.fit(X_train_val, y_train_val)
    dummy_test_metrics = evaluate_predictions(
        y_test, dummy_final.predict_proba(X_test)[:, 1], test_groups, DEFAULT_THRESHOLD
    )

    # 2. Logistic Regression sweep (linear + spline)
    lr_candidates: List[Dict[str, Any]] = []
    best_lr_cfg: Optional[Dict[str, Any]] = None
    best_lr_pipe: Optional[Pipeline] = None

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        for variant in ("linear", "spline"):
            for c_val in (0.1, 1.0, 10.0):
                pipe = build_lr_pipeline(C_value=c_val, variant=variant)
                pipe.fit(X_train, y_train)
                val_prob = pipe.predict_proba(X_val)[:, 1]
                val_m = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
                entry = {
                    "variant": variant,
                    "C": c_val,
                    "val_pr_auc": val_m["pr_auc"],
                    "val_roc_auc": val_m["roc_auc"],
                    "val_ndcg_at_3": val_m["ranking"]["ndcg_at_3"],
                    "val_f1_at_0_5": val_m["f1_score"],
                }
                lr_candidates.append(entry)
                key = (val_m["pr_auc"], val_m["ranking"]["ndcg_at_3"])
                if best_lr_cfg is None or key > best_lr_cfg["_key"]:
                    opt_t, opt_f1 = find_best_f1_threshold(y_val, val_prob)
                    best_lr_cfg = {
                        "_key": key,
                        "variant": variant,
                        "C": c_val,
                        "val_metrics_0_5": val_m,
                        "val_f1_opt_threshold": opt_t,
                        "val_f1_opt_score": opt_f1,
                    }
                    best_lr_pipe = pipe

    assert best_lr_cfg is not None and best_lr_pipe is not None

    # 3. Random Forest sweep
    rf_candidates: List[Dict[str, Any]] = []
    best_rf_cfg: Optional[Dict[str, Any]] = None
    best_rf_pipe: Optional[Pipeline] = None

    for depth in (8, 12, 16):
        for leaf in (5, 15, 30):
            pipe = build_rf_pipeline(max_depth=depth, min_samples_leaf=leaf)
            pipe.fit(X_train, y_train)
            val_prob = pipe.predict_proba(X_val)[:, 1]
            val_m = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
            entry = {
                "max_depth": depth,
                "min_samples_leaf": leaf,
                "val_pr_auc": val_m["pr_auc"],
                "val_roc_auc": val_m["roc_auc"],
                "val_ndcg_at_3": val_m["ranking"]["ndcg_at_3"],
                "val_f1_at_0_5": val_m["f1_score"],
            }
            rf_candidates.append(entry)
            key = (val_m["pr_auc"], val_m["ranking"]["ndcg_at_3"])
            if best_rf_cfg is None or key > best_rf_cfg["_key"]:
                opt_t, opt_f1 = find_best_f1_threshold(y_val, val_prob)
                best_rf_cfg = {
                    "_key": key,
                    "max_depth": depth,
                    "min_samples_leaf": leaf,
                    "val_metrics_0_5": val_m,
                    "val_f1_opt_threshold": opt_t,
                    "val_f1_opt_score": opt_f1,
                }
                best_rf_pipe = pipe

    assert best_rf_cfg is not None and best_rf_pipe is not None

    # 4. HistGradientBoosting sweep
    hgb_candidates: List[Dict[str, Any]] = []
    best_hgb_cfg: Optional[Dict[str, Any]] = None
    best_hgb_pipe: Optional[Pipeline] = None

    for depth in (4, 6, 8):
        for lr in (0.05, 0.1):
            for leaf in (20, 40):
                pipe = build_hgb_pipeline(max_depth=depth, learning_rate=lr, min_samples_leaf=leaf)
                pipe.fit(X_train, y_train)
                val_prob = pipe.predict_proba(X_val)[:, 1]
                val_m = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
                entry = {
                    "max_depth": depth,
                    "learning_rate": lr,
                    "min_samples_leaf": leaf,
                    "val_pr_auc": val_m["pr_auc"],
                    "val_roc_auc": val_m["roc_auc"],
                    "val_ndcg_at_3": val_m["ranking"]["ndcg_at_3"],
                    "val_f1_at_0_5": val_m["f1_score"],
                }
                hgb_candidates.append(entry)
                key = (val_m["pr_auc"], val_m["ranking"]["ndcg_at_3"])
                if best_hgb_cfg is None or key > best_hgb_cfg["_key"]:
                    opt_t, opt_f1 = find_best_f1_threshold(y_val, val_prob)
                    best_hgb_cfg = {
                        "_key": key,
                        "max_depth": depth,
                        "learning_rate": lr,
                        "min_samples_leaf": leaf,
                        "val_metrics_0_5": val_m,
                        "val_f1_opt_threshold": opt_t,
                        "val_f1_opt_score": opt_f1,
                    }
                    best_hgb_pipe = pipe

    assert best_hgb_cfg is not None and best_hgb_pipe is not None

    # Permutation importance on Validation (using train-only fitted pipelines, zero test leakage)
    perm_lr = compute_perm_importance(best_lr_pipe, X_val, y_val)
    perm_rf = compute_perm_importance(best_rf_pipe, X_val, y_val)
    perm_hgb = compute_perm_importance(best_hgb_pipe, X_val, y_val)

    # Refit best per family on Train + Validation and evaluate ONCE on Test
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", ConvergenceWarning)
        lr_final = build_lr_pipeline(C_value=best_lr_cfg["C"], variant=best_lr_cfg["variant"])
        lr_final.fit(X_train_val, y_train_val)

    rf_final = build_rf_pipeline(
        max_depth=best_rf_cfg["max_depth"],
        min_samples_leaf=best_rf_cfg["min_samples_leaf"],
    )
    rf_final.fit(X_train_val, y_train_val)

    hgb_final = build_hgb_pipeline(
        max_depth=best_hgb_cfg["max_depth"],
        learning_rate=best_hgb_cfg["learning_rate"],
        min_samples_leaf=best_hgb_cfg["min_samples_leaf"],
    )
    hgb_final.fit(X_train_val, y_train_val)

    lr_test_prob = lr_final.predict_proba(X_test)[:, 1]
    rf_test_prob = rf_final.predict_proba(X_test)[:, 1]
    hgb_test_prob = hgb_final.predict_proba(X_test)[:, 1]

    lr_test_m = evaluate_predictions(y_test, lr_test_prob, test_groups, DEFAULT_THRESHOLD)
    rf_test_m = evaluate_predictions(y_test, rf_test_prob, test_groups, DEFAULT_THRESHOLD)
    hgb_test_m = evaluate_predictions(y_test, hgb_test_prob, test_groups, DEFAULT_THRESHOLD)

    lr_slices = compute_slice_metrics(test_df, y_test, lr_test_prob, DEFAULT_THRESHOLD)
    rf_slices = compute_slice_metrics(test_df, y_test, rf_test_prob, DEFAULT_THRESHOLD)
    hgb_slices = compute_slice_metrics(test_df, y_test, hgb_test_prob, DEFAULT_THRESHOLD)

    # Select winning model strictly on Validation (PR-AUC primary, NDCG@3 tie-break)
    family_board = [
        {
            "family_key": "logistic_regression",
            "model_type": "LogisticRegression",
            "val_key": best_lr_cfg["_key"],
            "pipeline": lr_final,
            "hyperparameters": {
                "variant": best_lr_cfg["variant"],
                "C": best_lr_cfg["C"],
                "solver": "lbfgs",
                "max_iter": 3000,
                "random_state": RANDOM_SEED,
            },
            "val_metrics": best_lr_cfg["val_metrics_0_5"],
            "f1_opt_threshold": best_lr_cfg["val_f1_opt_threshold"],
            "test_metrics": lr_test_m,
            "slice_metrics": lr_slices,
        },
        {
            "family_key": "random_forest",
            "model_type": "RandomForestClassifier",
            "val_key": best_rf_cfg["_key"],
            "pipeline": rf_final,
            "hyperparameters": {
                "n_estimators": 300,
                "max_depth": best_rf_cfg["max_depth"],
                "min_samples_leaf": best_rf_cfg["min_samples_leaf"],
                "random_state": RANDOM_SEED,
            },
            "val_metrics": best_rf_cfg["val_metrics_0_5"],
            "f1_opt_threshold": best_rf_cfg["val_f1_opt_threshold"],
            "test_metrics": rf_test_m,
            "slice_metrics": rf_slices,
        },
        {
            "family_key": "hist_gradient_boosting",
            "model_type": "HistGradientBoostingClassifier",
            "val_key": best_hgb_cfg["_key"],
            "pipeline": hgb_final,
            "hyperparameters": {
                "max_depth": best_hgb_cfg["max_depth"],
                "learning_rate": best_hgb_cfg["learning_rate"],
                "min_samples_leaf": best_hgb_cfg["min_samples_leaf"],
                "max_iter": 300,
                "random_state": RANDOM_SEED,
            },
            "val_metrics": best_hgb_cfg["val_metrics_0_5"],
            "f1_opt_threshold": best_hgb_cfg["val_f1_opt_threshold"],
            "test_metrics": hgb_test_m,
            "slice_metrics": hgb_slices,
        },
    ]
    winner = max(family_board, key=lambda x: x["val_key"])

    # Compute exact observed training ranges from Train+Validation (fitted distribution)
    feature_ranges, cat_values = compute_observed_bounds(train_val_df)

    # Save V2 model artifacts cleanly without touching V1
    models_dir.mkdir(parents=True, exist_ok=True)
    lr_path = models_dir / "logistic_regression_v2.joblib"
    rf_path = models_dir / "random_forest_v2.joblib"
    hgb_path = models_dir / "hist_gradient_boosting_v2.joblib"
    winner_path = models_dir / "opportunity_model_v2.joblib"

    joblib.dump(lr_final, lr_path)
    joblib.dump(rf_final, rf_path)
    joblib.dump(hgb_final, hgb_path)
    joblib.dump(winner["pipeline"], winner_path)

    model_metadata = {
        "model_name": "nexus_opportunity_engine_v2",
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "recommended_model_type": winner["model_type"],
        "selected_family": winner["family_key"],
        "target_column": "opportunity_suitability",
        "output_score_name": "opportunity_suitability_score",
        "score_disclaimer": (
            "opportunity_suitability_score is a simulated backhaul suitability score learned from "
            "Synthetic Dataset V2 (14,000 eligible samples); NOT real booking probability and NOT "
            "profitability/margin."
        ),
        "feature_columns": ALL_FEATURES,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "feature_observed_ranges": feature_ranges,
        "categorical_observed_values": cat_values,
        "selected_hyperparameters": winner["hyperparameters"],
        "thresholds": {
            "default_operational_threshold": DEFAULT_THRESHOLD,
            "validation_f1_optimal_threshold": winner["f1_opt_threshold"],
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
        "test_summary": {
            "roc_auc": winner["test_metrics"]["roc_auc"],
            "pr_auc": winner["test_metrics"]["pr_auc"],
            "f1_score_at_0_5": winner["test_metrics"]["f1_score"],
            "precision_at_3_relevant_groups": winner["test_metrics"]["ranking"]["precision_at_3_relevant_groups"],
            "ndcg_at_3": winner["test_metrics"]["ranking"]["ndcg_at_3"],
            "brier_score": winner["test_metrics"]["brier_score"],
            "log_loss": winner["test_metrics"]["log_loss"],
        },
        "slice_test_summary": {
            sname: {
                "row_count": svals["row_count"],
                "pr_auc": svals["pr_auc"],
                "roc_auc": svals["roc_auc"],
                "ndcg_at_3": svals["ranking"]["ndcg_at_3"],
                "f1_score": svals["f1_score"],
            }
            for sname, svals in winner["slice_metrics"].items()
        },
    }

    training_metrics = {
        "model_version": MODEL_VERSION,
        "dataset_version": DATASET_VERSION,
        "dataset_validation_summary": validation_report,
        "selection_rule": "Validation PR-AUC primary, Validation NDCG@3 tie-break",
        "selected_winner": winner["family_key"],
        "selected_model_type": winner["model_type"],
        "validation_sweeps": {
            "logistic_regression": lr_candidates,
            "random_forest": rf_candidates,
            "hist_gradient_boosting": hgb_candidates,
        },
        "validation_comparison_at_0_5": {
            "dummy_prior": dummy_val_metrics,
            "logistic_regression": best_lr_cfg["val_metrics_0_5"],
            "random_forest": best_rf_cfg["val_metrics_0_5"],
            "hist_gradient_boosting": best_hgb_cfg["val_metrics_0_5"],
        },
        "test_evaluation": {
            "dummy_prior": dummy_test_metrics,
            "logistic_regression": lr_test_m,
            "random_forest": rf_test_m,
            "hist_gradient_boosting": hgb_test_m,
        },
        "test_slices": {
            "logistic_regression": lr_slices,
            "random_forest": rf_slices,
            "hist_gradient_boosting": hgb_slices,
        },
    }

    rf_clf = rf_final.named_steps["classifier"]
    rf_feat_names = list(rf_final.named_steps["preprocessor"].get_feature_names_out())
    rf_gini = sorted(
        [
            {"feature": n, "importance": round(float(v), 6)}
            for n, v in zip(rf_feat_names, rf_clf.feature_importances_)
        ],
        key=lambda x: x["importance"],
        reverse=True,
    )

    feature_importance = {
        "model_version": MODEL_VERSION,
        "recommended_model_type": winner["model_type"],
        "validation_permutation_importance_pr_auc": {
            "logistic_regression": perm_lr,
            "random_forest": perm_rf,
            "hist_gradient_boosting": perm_hgb,
        },
        "random_forest_gini_importance": rf_gini,
    }

    (models_dir / "model_metadata_v2.json").write_text(
        json.dumps(model_metadata, indent=2), encoding="utf-8"
    )
    (models_dir / "training_metrics_v2.json").write_text(
        json.dumps(training_metrics, indent=2), encoding="utf-8"
    )
    (models_dir / "feature_importance_v2.json").write_text(
        json.dumps(feature_importance, indent=2), encoding="utf-8"
    )

    return {
        "winner": winner["family_key"],
        "winner_type": winner["model_type"],
        "winner_hyperparameters": winner["hyperparameters"],
        "validation_comparison": {
            "dummy_pr_auc": dummy_val_metrics["pr_auc"],
            "lr_pr_auc": best_lr_cfg["val_metrics_0_5"]["pr_auc"],
            "rf_pr_auc": best_rf_cfg["val_metrics_0_5"]["pr_auc"],
            "hgb_pr_auc": best_hgb_cfg["val_metrics_0_5"]["pr_auc"],
        },
        "test_comparison": {
            "dummy": {
                "pr_auc": dummy_test_metrics["pr_auc"],
                "roc_auc": dummy_test_metrics["roc_auc"],
                "ndcg_at_3": dummy_test_metrics["ranking"]["ndcg_at_3"],
            },
            "logistic_regression": {
                "pr_auc": lr_test_m["pr_auc"],
                "roc_auc": lr_test_m["roc_auc"],
                "f1": lr_test_m["f1_score"],
                "ndcg_at_3": lr_test_m["ranking"]["ndcg_at_3"],
                "brier": lr_test_m["brier_score"],
            },
            "random_forest": {
                "pr_auc": rf_test_m["pr_auc"],
                "roc_auc": rf_test_m["roc_auc"],
                "f1": rf_test_m["f1_score"],
                "ndcg_at_3": rf_test_m["ranking"]["ndcg_at_3"],
                "brier": rf_test_m["brier_score"],
            },
            "hist_gradient_boosting": {
                "pr_auc": hgb_test_m["pr_auc"],
                "roc_auc": hgb_test_m["roc_auc"],
                "f1": hgb_test_m["f1_score"],
                "ndcg_at_3": hgb_test_m["ranking"]["ndcg_at_3"],
                "brier": hgb_test_m["brier_score"],
            },
        },
        "winner_slice_summary": model_metadata["slice_test_summary"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Nexus Opportunity Engine V2 models")
    ai_engine_root = Path(__file__).resolve().parent.parent
    parser.add_argument("--data-dir", type=Path, default=ai_engine_root / "data" / "generated")
    parser.add_argument("--models-dir", type=Path, default=ai_engine_root / "models")
    args = parser.parse_args()

    summary = train_and_evaluate_v2(args.data_dir, args.models_dir)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
