#!/usr/bin/env python3
"""Smoke test for reloading trained Nexus Opportunity Engine V1 artifacts and running predict_proba()."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd


def main() -> None:
    base_dir = Path(__file__).resolve().parent.parent
    models_dir = base_dir / "models"
    data_path = base_dir / "data" / "generated" / "opportunity_eligible_v1.csv"

    with (models_dir / "model_metadata_v1.json").open("r", encoding="utf-8") as f:
        metadata = json.load(f)

    feature_cols = metadata["feature_columns"]
    assert len(feature_cols) == 8

    primary_model = joblib.load(models_dir / metadata["artifacts"]["primary_model"])
    lr_model = joblib.load(models_dir / metadata["artifacts"]["logistic_regression"])
    rf_model = joblib.load(models_dir / metadata["artifacts"]["random_forest"])

    df = pd.read_csv(data_path)
    test_sample = df[df["split"] == "test"].head(5).copy()
    X_sample = test_sample[feature_cols]

    for name, model in [
        ("opportunity_model_v1", primary_model),
        ("logistic_regression_v1", lr_model),
        ("random_forest_v1", rf_model),
    ]:
        probs = model.predict_proba(X_sample)[:, 1]
        assert probs.shape == (5,), f"{name} unexpected output shape: {probs.shape}"
        assert np.all((probs >= 0.0) & (probs <= 1.0)), f"{name} probabilities out of [0, 1]"
        print(f"[SMOKE OK] {name} predict_proba on 5 test samples -> {np.round(probs, 4).tolist()}")

    # Test robustness on unknown categorical inspection value + missing numeric value
    unseen_row = X_sample.iloc[[0]].copy()
    unseen_row["vehicle_inspection_status"] = "experimental_unknown_category"
    unseen_row["turnaround_time_hours"] = np.nan

    for name, model in [
        ("opportunity_model_v1", primary_model),
        ("logistic_regression_v1", lr_model),
        ("random_forest_v1", rf_model),
    ]:
        prob_unseen = float(model.predict_proba(unseen_row)[0, 1])
        assert 0.0 <= prob_unseen <= 1.0, f"{name} unseen sample out of range"
        print(f"[UNSEEN CATEGORY + NAN OK] {name} -> opportunity_suitability_score={prob_unseen:.4f}")

    # Verify loaded test scores match recorded test PR-AUC / ROC-AUC from metadata
    from sklearn.metrics import average_precision_score, roc_auc_score

    test_full = df[df["split"] == "test"]
    X_test = test_full[feature_cols]
    y_test = test_full[metadata["target_column"]].to_numpy(dtype=int)

    reloaded_pr_auc = round(float(average_precision_score(y_test, primary_model.predict_proba(X_test)[:, 1])), 4)
    reloaded_roc_auc = round(float(roc_auc_score(y_test, primary_model.predict_proba(X_test)[:, 1])), 4)
    expected = metadata["test_summary"]["recommended_default_threshold"]
    assert reloaded_pr_auc == expected["pr_auc"], f"PR-AUC mismatch: {reloaded_pr_auc} vs {expected['pr_auc']}"
    assert reloaded_roc_auc == expected["roc_auc"], f"ROC-AUC mismatch: {reloaded_roc_auc} vs {expected['roc_auc']}"
    print(f"[RELOAD METRIC MATCH] Test PR-AUC={reloaded_pr_auc}, ROC-AUC={reloaded_roc_auc}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"SMOKE TEST FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
