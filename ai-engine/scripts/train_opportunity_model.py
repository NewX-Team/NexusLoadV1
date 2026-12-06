#!/usr/bin/env python3
"""Nexus Opportunity Engine V1 — Training, Validation, Test Evaluation, and Artifact Export.

Trains and evaluates:
- DummyClassifier baseline (strategy='prior')
- Model A: LogisticRegression Pipeline (median + StandardScaler, OHE handle_unknown='ignore')
- Model B: RandomForestClassifier Pipeline (median, OHE handle_unknown='ignore')

Strict discipline:
- Uses pre-computed leak-free splits from dataset_metadata_v1.json / opportunity_eligible_v1.csv.
- Hyperparameters and thresholds are selected ONLY on Validation set.
- Final models are refitted on Train + Validation and evaluated ONCE on held-out Test set.
- Output scores represent synthetic 'opportunity_suitability_score', NOT real booking probability.
"""

from __future__ import annotations

import argparse
import json
import math
import warnings
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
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
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from validate_synthetic_dataset import validate_all

MODEL_VERSION = "1.0.0"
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
CATEGORICAL_FEATURES = ["vehicle_inspection_status"]
ALL_FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def build_lr_pipeline(C_value: float) -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            (
                "num",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="median")),
                        ("scaler", StandardScaler()),
                    ]
                ),
                NUMERIC_FEATURES,
            ),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        (
                            "onehot",
                            OneHotEncoder(
                                handle_unknown="ignore",
                                sparse_output=False,
                            ),
                        ),
                    ]
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
    )
    classifier = LogisticRegression(
        C=C_value,
        max_iter=2000,
        random_state=RANDOM_SEED,
        solver="lbfgs",
    )
    return Pipeline(steps=[("preprocessor", preprocessor), ("classifier", classifier)])


def build_rf_pipeline(max_depth: int, min_samples_leaf: int) -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            (
                "num",
                Pipeline(steps=[("imputer", SimpleImputer(strategy="median"))]),
                NUMERIC_FEATURES,
            ),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        (
                            "onehot",
                            OneHotEncoder(
                                handle_unknown="ignore",
                                sparse_output=False,
                            ),
                        ),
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


def build_dummy_pipeline() -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("num", SimpleImputer(strategy="median"), NUMERIC_FEATURES),
            (
                "cat",
                Pipeline(
                    steps=[
                        ("imputer", SimpleImputer(strategy="most_frequent")),
                        (
                            "onehot",
                            OneHotEncoder(
                                handle_unknown="ignore",
                                sparse_output=False,
                            ),
                        ),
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


def compute_group_ranking_metrics(
    group_ids: np.ndarray,
    y_true: np.ndarray,
    y_prob: np.ndarray,
    k: int = 3,
) -> Dict[str, Any]:
    """Compute Precision@k and NDCG@k inside each scenario_group_id, then average across groups."""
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
            # Groups with zero positive labels have no relevant items to rank
            ndcgs_all.append(1.0)

    return {
        "total_groups": int(df_rank["group_id"].nunique()),
        "groups_with_positives": len(ndcgs_rel),
        f"precision_at_{k}_all_groups": round(float(np.mean(precisions_all)), 4),
        f"precision_at_{k}_relevant_groups": round(float(np.mean(precisions_rel)), 4) if precisions_rel else 0.0,
        f"ndcg_at_{k}": round(float(np.mean(ndcgs_rel)), 4) if ndcgs_rel else 0.0,
        f"ndcg_at_{k}_including_all_zero_groups": round(float(np.mean(ndcgs_all)), 4),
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

    return {
        "threshold": round(float(threshold), 4),
        "roc_auc": round(float(roc_auc_score(y_true, y_prob)), 4),
        "pr_auc": round(float(average_precision_score(y_true, y_prob)), 4),
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "log_loss": round(float(log_loss(y_true, np.clip(y_prob, 1e-15, 1.0 - 1e-15))), 4),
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
    for cand in np.arange(0.20, 0.81, 0.01):
        preds = (y_prob >= cand).astype(int)
        score = float(f1_score(y_true, preds, zero_division=0))
        if score > best_f1:
            best_f1 = score
            best_thresh = float(cand)
    return round(best_thresh, 2), round(best_f1, 4)


def extract_lr_coefficients(pipeline: Pipeline) -> Dict[str, Any]:
    preprocessor = pipeline.named_steps["preprocessor"]
    clf = pipeline.named_steps["classifier"]
    feat_names = list(preprocessor.get_feature_names_out())
    coefs = clf.coef_[0]

    items = []
    for name, val in zip(feat_names, coefs):
        items.append(
            {
                "feature": name,
                "coefficient": round(float(val), 6),
                "abs_coefficient": round(abs(float(val)), 6),
                "direction": "positive" if val >= 0 else "negative",
            }
        )
    items.sort(key=lambda x: x["abs_coefficient"], reverse=True)
    return {
        "intercept": round(float(clf.intercept_[0]), 6),
        "coefficients": items,
        "interpretation_note": (
            "Koefisien menunjukkan hubungan linear log-odds fitur yang terstandarisasi terhadap "
            "label simulasi opportunity_suitability, bukan pengaruh kausal di dunia nyata."
        ),
    }


def extract_rf_importance(
    pipeline_val: Pipeline,
    pipeline_final: Pipeline,
    X_val: pd.DataFrame,
    y_val: np.ndarray,
) -> Dict[str, Any]:
    preprocessor = pipeline_final.named_steps["preprocessor"]
    clf = pipeline_final.named_steps["classifier"]
    feat_names = list(preprocessor.get_feature_names_out())

    gini_items = [
        {"feature": name, "importance": round(float(imp), 6)}
        for name, imp in zip(feat_names, clf.feature_importances_)
    ]
    gini_items.sort(key=lambda x: x["importance"], reverse=True)

    # Permutation importance evaluated strictly on held-out Validation pipeline & Validation split
    perm_res = permutation_importance(
        pipeline_val,
        X_val,
        y_val,
        scoring="average_precision",
        n_repeats=15,
        random_state=RANDOM_SEED,
        n_jobs=1,
    )
    perm_items = [
        {
            "feature": col,
            "importance_mean": round(float(mean_val), 6),
            "importance_std": round(float(std_val), 6),
        }
        for col, mean_val, std_val in zip(
            ALL_FEATURES, perm_res.importances_mean, perm_res.importances_std
        )
    ]
    perm_items.sort(key=lambda x: x["importance_mean"], reverse=True)

    return {
        "gini_importance_final_model": gini_items,
        "permutation_importance_validation_pr_auc": perm_items,
        "correlation_caveat": (
            "Gini maupun permutation importance dapat terbagi antarfitur yang saling berkorelasi "
            "(misal weight_utilization_ratio <-> volume_utilization_ratio r=0.55 dan "
            "turnaround_time_hours <-> pickup_to_departure_buffer_hours r=0.56). Selain itu, "
            "pentingnya fitur pada dataset sintetis tidak otomatis merepresentasikan faktor terpenting "
            "di industri logistik nyata."
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and evaluate Nexus Opportunity Engine V1 models.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    parser.add_argument(
        "--models-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "models",
    )
    args = parser.parse_args()

    # 1. Pre-training audit & validation gate
    print("[1/6] Running dataset validation gate...")
    validate_all(args.data_dir)

    metadata_path = args.data_dir / "dataset_metadata_v1.json"
    dataset_path = args.data_dir / "opportunity_eligible_v1.csv"

    with metadata_path.open("r", encoding="utf-8") as f:
        dataset_meta = json.load(f)

    assert dataset_meta["ml_feature_columns"] == ALL_FEATURES, "Dataset metadata features mismatch"
    target_col = dataset_meta["target_column"]
    assert target_col == "opportunity_suitability"

    df = pd.read_csv(dataset_path)
    excluded_flat = {
        col
        for vals in dataset_meta["excluded_from_ml_features"].values()
        for col in vals
    }
    assert set(ALL_FEATURES).isdisjoint(excluded_flat), "Feature contract overlaps excluded columns!"
    assert target_col not in ALL_FEATURES

    train_df = df[df["split"] == "train"].copy()
    val_df = df[df["split"] == "validation"].copy()
    test_df = df[df["split"] == "test"].copy()
    train_val_df = df[df["split"].isin(["train", "validation"])].copy()

    # Verify zero group overlap across splits
    for gid_col in ("scenario_group_id", "trip_group_id", "shipment_group_id"):
        tr_g, va_g, te_g = set(train_df[gid_col]), set(val_df[gid_col]), set(test_df[gid_col])
        assert tr_g.isdisjoint(va_g) and tr_g.isdisjoint(te_g) and va_g.isdisjoint(te_g)

    X_train = train_df[ALL_FEATURES]
    y_train = train_df[target_col].to_numpy(dtype=int)

    X_val = val_df[ALL_FEATURES]
    y_val = val_df[target_col].to_numpy(dtype=int)
    val_groups = val_df["scenario_group_id"].to_numpy()

    X_train_val = train_val_df[ALL_FEATURES]
    y_train_val = train_val_df[target_col].to_numpy(dtype=int)

    X_test = test_df[ALL_FEATURES]
    y_test = test_df[target_col].to_numpy(dtype=int)
    test_groups = test_df["scenario_group_id"].to_numpy()

    print(
        f"[2/6] Loaded pre-defined splits: train={len(train_df)}, "
        f"validation={len(val_df)}, test={len(test_df)}, features={len(ALL_FEATURES)}"
    )

    # 2. DummyClassifier Baseline
    dummy_val_pipe = build_dummy_pipeline()
    dummy_val_pipe.fit(X_train, y_train)
    dummy_val_prob = dummy_val_pipe.predict_proba(X_val)[:, 1]
    dummy_val_metrics = evaluate_predictions(y_val, dummy_val_prob, val_groups, DEFAULT_THRESHOLD)

    # 3. Logistic Regression sweep on Validation
    print("[3/6] Training Logistic Regression candidates (C = 0.1, 1.0, 10.0)...")
    lr_candidates = []
    lr_convergence_warnings: List[str] = []

    for c_val in [0.1, 1.0, 10.0]:
        pipe = build_lr_pipeline(c_val)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always", ConvergenceWarning)
            pipe.fit(X_train, y_train)
            for w in caught:
                if issubclass(w.category, ConvergenceWarning):
                    lr_convergence_warnings.append(f"C={c_val}: {w.message}")

        val_prob = pipe.predict_proba(X_val)[:, 1]
        metrics_default = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
        opt_thresh, opt_f1 = find_best_f1_threshold(y_val, val_prob)
        metrics_tuned = evaluate_predictions(y_val, val_prob, val_groups, opt_thresh)
        lr_candidates.append(
            {
                "hyperparameters": {"C": c_val, "max_iter": 2000, "solver": "lbfgs"},
                "n_iter": [int(n) for n in pipe.named_steps["classifier"].n_iter_],
                "validation_default_threshold": metrics_default,
                "validation_optimal_f1_threshold": {
                    "threshold": opt_thresh,
                    "f1_score": opt_f1,
                    "metrics": metrics_tuned,
                },
                "_pipeline": pipe,
            }
        )

    best_lr = max(
        lr_candidates,
        key=lambda item: (
            item["validation_default_threshold"]["pr_auc"],
            item["validation_default_threshold"]["ranking"]["ndcg_at_3"],
            -item["validation_default_threshold"]["log_loss"],
        ),
    )

    # 4. Random Forest sweep on Validation
    print("[4/6] Training Random Forest candidates (n_estimators=300)...")
    rf_candidates = []
    for max_depth in [6, 10, 14]:
        for min_samples_leaf in [5, 15, 30]:
            pipe = build_rf_pipeline(max_depth=max_depth, min_samples_leaf=min_samples_leaf)
            pipe.fit(X_train, y_train)
            val_prob = pipe.predict_proba(X_val)[:, 1]
            metrics_default = evaluate_predictions(y_val, val_prob, val_groups, DEFAULT_THRESHOLD)
            opt_thresh, opt_f1 = find_best_f1_threshold(y_val, val_prob)
            metrics_tuned = evaluate_predictions(y_val, val_prob, val_groups, opt_thresh)
            rf_candidates.append(
                {
                    "hyperparameters": {
                        "n_estimators": 300,
                        "max_depth": max_depth,
                        "min_samples_leaf": min_samples_leaf,
                    },
                    "validation_default_threshold": metrics_default,
                    "validation_optimal_f1_threshold": {
                        "threshold": opt_thresh,
                        "f1_score": opt_f1,
                        "metrics": metrics_tuned,
                    },
                    "_pipeline": pipe,
                }
            )

    best_rf = max(
        rf_candidates,
        key=lambda item: (
            item["validation_default_threshold"]["pr_auc"],
            item["validation_default_threshold"]["ranking"]["ndcg_at_3"],
            -item["validation_default_threshold"]["log_loss"],
        ),
    )

    # Select recommended overall model strictly from Validation results
    lr_val_key = (
        best_lr["validation_default_threshold"]["pr_auc"],
        best_lr["validation_default_threshold"]["ranking"]["ndcg_at_3"],
        -best_lr["validation_default_threshold"]["log_loss"],
    )
    rf_val_key = (
        best_rf["validation_default_threshold"]["pr_auc"],
        best_rf["validation_default_threshold"]["ranking"]["ndcg_at_3"],
        -best_rf["validation_default_threshold"]["log_loss"],
    )

    recommended_family = "random_forest" if rf_val_key >= lr_val_key else "logistic_regression"

    # 5. Final evaluation: refit best per family on Train + Validation, evaluate ONCE on Test
    print("[5/6] Refitting best candidates on Train + Validation and evaluating ONCE on Test set...")
    final_dummy = build_dummy_pipeline()
    final_dummy.fit(X_train_val, y_train_val)
    dummy_test_prob = final_dummy.predict_proba(X_test)[:, 1]
    dummy_test_metrics = evaluate_predictions(y_test, dummy_test_prob, test_groups, DEFAULT_THRESHOLD)

    final_lr = build_lr_pipeline(best_lr["hyperparameters"]["C"])
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always", ConvergenceWarning)
        final_lr.fit(X_train_val, y_train_val)
        for w in caught:
            if issubclass(w.category, ConvergenceWarning):
                lr_convergence_warnings.append(f"final_train_val: {w.message}")
    lr_test_prob = final_lr.predict_proba(X_test)[:, 1]
    lr_test_default = evaluate_predictions(y_test, lr_test_prob, test_groups, DEFAULT_THRESHOLD)
    lr_val_opt_thresh = best_lr["validation_optimal_f1_threshold"]["threshold"]
    lr_test_val_thresh = evaluate_predictions(y_test, lr_test_prob, test_groups, lr_val_opt_thresh)

    final_rf = build_rf_pipeline(
        max_depth=best_rf["hyperparameters"]["max_depth"],
        min_samples_leaf=best_rf["hyperparameters"]["min_samples_leaf"],
    )
    final_rf.fit(X_train_val, y_train_val)
    rf_test_prob = final_rf.predict_proba(X_test)[:, 1]
    rf_test_default = evaluate_predictions(y_test, rf_test_prob, test_groups, DEFAULT_THRESHOLD)
    rf_val_opt_thresh = best_rf["validation_optimal_f1_threshold"]["threshold"]
    rf_test_val_thresh = evaluate_predictions(y_test, rf_test_prob, test_groups, rf_val_opt_thresh)

    # 6. Interpretability & Artifact Persistence
    print("[6/6] Computing interpretability analyses and saving model artifacts...")
    lr_interpretability = extract_lr_coefficients(final_lr)
    rf_interpretability = extract_rf_importance(best_rf["_pipeline"], final_rf, X_val, y_val)

    args.models_dir.mkdir(parents=True, exist_ok=True)
    lr_artifact_path = args.models_dir / "logistic_regression_v1.joblib"
    rf_artifact_path = args.models_dir / "random_forest_v1.joblib"
    primary_artifact_path = args.models_dir / "opportunity_model_v1.joblib"

    joblib.dump(final_lr, lr_artifact_path)
    joblib.dump(final_rf, rf_artifact_path)
    recommended_pipeline = final_rf if recommended_family == "random_forest" else final_lr
    recommended_params = (
        best_rf["hyperparameters"] if recommended_family == "random_forest" else best_lr["hyperparameters"]
    )
    recommended_val_thresh = (
        rf_val_opt_thresh if recommended_family == "random_forest" else lr_val_opt_thresh
    )
    joblib.dump(recommended_pipeline, primary_artifact_path)

    split_info = {
        "train": {
            "rows": int(len(train_df)),
            "groups": int(train_df["scenario_group_id"].nunique()),
            "positives": int(y_train.sum()),
            "negatives": int(len(y_train) - y_train.sum()),
        },
        "validation": {
            "rows": int(len(val_df)),
            "groups": int(val_df["scenario_group_id"].nunique()),
            "positives": int(y_val.sum()),
            "negatives": int(len(y_val) - y_val.sum()),
        },
        "test": {
            "rows": int(len(test_df)),
            "groups": int(test_df["scenario_group_id"].nunique()),
            "positives": int(y_test.sum()),
            "negatives": int(len(y_test) - y_test.sum()),
        },
    }

    training_metrics = {
        "model_version": MODEL_VERSION,
        "dataset_version": dataset_meta["dataset_version"],
        "random_seed": RANDOM_SEED,
        "output_score_name": "opportunity_suitability_score",
        "synthetic_label_disclaimer": (
            "Model predicts synthetic 'opportunity_suitability_score' (0-1) from simulated V1 dataset, "
            "NOT real-world booking acceptance probability."
        ),
        "splits": split_info,
        "dummy_baseline": {
            "strategy": "prior",
            "validation": dummy_val_metrics,
            "test": dummy_test_metrics,
        },
        "logistic_regression": {
            "convergence_warnings": lr_convergence_warnings,
            "validation_candidates": [
                {k: v for k, v in cand.items() if k != "_pipeline"}
                for cand in lr_candidates
            ],
            "selected_hyperparameters": best_lr["hyperparameters"],
            "selected_validation_metrics": best_lr["validation_default_threshold"],
            "validation_optimal_f1_threshold": best_lr["validation_optimal_f1_threshold"],
            "final_test_metrics_default_threshold": lr_test_default,
            "final_test_metrics_validation_optimal_threshold": lr_test_val_thresh,
        },
        "random_forest": {
            "validation_candidates": [
                {k: v for k, v in cand.items() if k != "_pipeline"}
                for cand in rf_candidates
            ],
            "selected_hyperparameters": best_rf["hyperparameters"],
            "selected_validation_metrics": best_rf["validation_default_threshold"],
            "validation_optimal_f1_threshold": best_rf["validation_optimal_f1_threshold"],
            "final_test_metrics_default_threshold": rf_test_default,
            "final_test_metrics_validation_optimal_threshold": rf_test_val_thresh,
        },
        "model_selection": {
            "criterion": "Highest validation PR-AUC, tie-broken by validation NDCG@3 and lowest Log Loss",
            "recommended_model": recommended_family,
            "recommended_artifact": str(primary_artifact_path.name),
        },
    }

    model_metadata = {
        "model_name": "Nexus Opportunity Engine",
        "model_version": MODEL_VERSION,
        "dataset_version": dataset_meta["dataset_version"],
        "recommended_model_type": recommended_family,
        "random_seed": RANDOM_SEED,
        "target_column": target_col,
        "output_score_name": "opportunity_suitability_score",
        "output_interpretation": (
            "Score in [0, 1] predicting synthetic backhaul opportunity suitability; "
            "not a real-world booking probability."
        ),
        "feature_columns": ALL_FEATURES,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "selected_hyperparameters": {
            "recommended": recommended_params,
            "logistic_regression": best_lr["hyperparameters"],
            "random_forest": best_rf["hyperparameters"],
        },
        "thresholds": {
            "default": DEFAULT_THRESHOLD,
            "validation_optimal_f1": recommended_val_thresh,
        },
        "splits": split_info,
        "artifacts": {
            "primary_model": "opportunity_model_v1.joblib",
            "logistic_regression": "logistic_regression_v1.joblib",
            "random_forest": "random_forest_v1.joblib",
            "training_metrics": "training_metrics_v1.json",
            "feature_importance": "feature_importance_v1.json",
        },
        "test_summary": {
            "recommended_default_threshold": (
                rf_test_default if recommended_family == "random_forest" else lr_test_default
            ),
            "logistic_regression_default": lr_test_default,
            "random_forest_default": rf_test_default,
            "dummy_baseline": dummy_test_metrics,
        },
    }

    feature_importance_report = {
        "model_version": MODEL_VERSION,
        "dataset_version": dataset_meta["dataset_version"],
        "logistic_regression": lr_interpretability,
        "random_forest": rf_interpretability,
    }

    with (args.models_dir / "training_metrics_v1.json").open("w", encoding="utf-8") as f:
        json.dump(training_metrics, f, indent=2)
    with (args.models_dir / "model_metadata_v1.json").open("w", encoding="utf-8") as f:
        json.dump(model_metadata, f, indent=2)
    with (args.models_dir / "feature_importance_v1.json").open("w", encoding="utf-8") as f:
        json.dump(feature_importance_report, f, indent=2)

    print(
        f"Training complete. Recommended model: {recommended_family} | "
        f"LR Val PR-AUC={best_lr['validation_default_threshold']['pr_auc']} -> Test PR-AUC={lr_test_default['pr_auc']} | "
        f"RF Val PR-AUC={best_rf['validation_default_threshold']['pr_auc']} -> Test PR-AUC={rf_test_default['pr_auc']}"
    )


if __name__ == "__main__":
    main()
