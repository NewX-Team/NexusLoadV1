#!/usr/bin/env python3
"""Automated mathematical, temporal, leakage, and schema validator for Nexus Opportunity Engine V1 datasets."""

from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Set

from generate_synthetic_dataset import (
    ACTUAL_INSPECTION_STATUSES,
    ACTUAL_SHIPMENT_STATUSES,
    ACTUAL_TRIP_STATUSES,
    ACTUAL_VEHICLE_STATUSES,
    ELIGIBLE_CSV_COLUMNS,
    INELIGIBLE_CSV_COLUMNS,
    MIN_DEADLINE_SLACK_HOURS,
    MIN_PICKUP_LEAD_TIME_HOURS,
    MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS,
    MIN_TURNAROUND_HOURS,
    ML_FEATURE_COLUMNS,
    check_eligibility,
    normalize_text,
)

FORBIDDEN_FEATURE_NAMES = {
    "scenario_group_id",
    "trip_group_id",
    "shipment_group_id",
    "split",
    "prediction_as_of_at",
    "provider_id",
    "requester_id",
    "user_id",
    "booking_status",
    "agreed_price_idr",
    "provider_historical_completion_rate",
    "actual_departure_at",
    "actual_arrival_at",
    "vehicle_type_compatibility",
    "cargo_compatibility",
    "pickup_lead_time_hours",
    "remaining_weight_after_shipment",
    "remaining_volume_after_shipment",
    "latent_probability",
    "p",
}


def parse_iso_aware(value: str, label: str) -> datetime:
    dt = datetime.fromisoformat(value)
    assert dt.tzinfo is not None, f"{label} must be timezone-aware ISO-8601: {value}"
    assert dt.utcoffset().total_seconds() == 7 * 3600, f"{label} expected +07:00 offset: {value}"
    return dt


def load_csv_rows(path: Path) -> List[Dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def coerce_row_types(raw: Dict[str, str]) -> Dict[str, Any]:
    return {
        **raw,
        "vehicle_max_weight_kg": float(raw["vehicle_max_weight_kg"]),
        "vehicle_max_volume_m3": float(raw["vehicle_max_volume_m3"]),
        "shipment_weight_kg": float(raw["shipment_weight_kg"]),
        "shipment_volume_m3": float(raw["shipment_volume_m3"]),
        "vehicle_type_compatibility": int(raw["vehicle_type_compatibility"]),
        "cargo_compatibility": int(raw["cargo_compatibility"]),
        "weight_utilization_ratio": float(raw["weight_utilization_ratio"]),
        "volume_utilization_ratio": float(raw["volume_utilization_ratio"]),
        "pickup_lead_time_hours": float(raw["pickup_lead_time_hours"]),
        "turnaround_time_hours": float(raw["turnaround_time_hours"]),
        "pickup_to_departure_buffer_hours": float(raw["pickup_to_departure_buffer_hours"]),
        "estimated_return_duration_hours": float(raw["estimated_return_duration_hours"]),
        "delivery_deadline_slack_hours": float(raw["delivery_deadline_slack_hours"]),
        "has_vehicle_preference": int(raw["has_vehicle_preference"]),
    }


def validate_all(data_dir: Path) -> Dict[str, Any]:
    eligible_path = data_dir / "opportunity_eligible_v1.csv"
    ineligible_path = data_dir / "opportunity_ineligible_v1.csv"
    metadata_path = data_dir / "dataset_metadata_v1.json"

    for p in (eligible_path, ineligible_path, metadata_path):
        assert p.exists(), f"Missing generated file: {p}"

    with metadata_path.open("r", encoding="utf-8") as f:
        metadata = json.load(f)

    # 1. Validate ML feature contract (no IDs, raw timestamps, constant-1 columns, or forbidden leakage cols)
    declared_ml_cols = metadata.get("ml_feature_columns", [])
    assert declared_ml_cols == ML_FEATURE_COLUMNS, "ml_feature_columns mismatch in metadata"
    for col in declared_ml_cols:
        assert col not in FORBIDDEN_FEATURE_NAMES, f"Forbidden column in ml_feature_columns: {col}"
        assert not col.endswith("_at"), f"Raw timestamp column cannot be in ml_feature_columns: {col}"

    # 2. Load & validate Eligible Dataset
    raw_eligible = load_csv_rows(eligible_path)
    assert len(raw_eligible) >= 7500, f"Expected ~8000 eligible rows, got {len(raw_eligible)}"
    assert list(raw_eligible[0].keys()) == ELIGIBLE_CSV_COLUMNS, "Eligible CSV headers mismatch"

    seen_pairs: Set[tuple] = set()
    split_groups: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    trip_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    ship_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    split_counts: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}
    split_pos: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}

    numeric_feature_values: Dict[str, List[float]] = {
        "weight_utilization_ratio": [],
        "volume_utilization_ratio": [],
        "turnaround_time_hours": [],
        "pickup_to_departure_buffer_hours": [],
        "estimated_return_duration_hours": [],
        "delivery_deadline_slack_hours": [],
        "has_vehicle_preference": [],
    }
    insp_set: Set[str] = set()

    for idx, raw in enumerate(raw_eligible):
        row = coerce_row_types(raw)
        target = int(raw["opportunity_suitability"])
        assert target in (0, 1), f"Invalid target value at row {idx}: {target}"

        # Enum checks
        assert row["first_trip_status"] in ACTUAL_TRIP_STATUSES
        assert row["shipment_status"] in ACTUAL_SHIPMENT_STATUSES
        assert row["vehicle_status"] in ACTUAL_VEHICLE_STATUSES
        assert row["vehicle_inspection_status"] in ACTUAL_INSPECTION_STATUSES

        # Duplicate pair check
        pair = (row["trip_group_id"], row["shipment_group_id"])
        assert pair not in seen_pairs, f"Duplicate candidate pair detected: {pair}"
        seen_pairs.add(pair)

        # Split group tracking
        split = row["split"]
        assert split in ("train", "validation", "test"), f"Unexpected split: {split}"
        split_counts[split] += 1
        split_pos[split] += target
        split_groups[split].add(row["scenario_group_id"])
        trip_splits[split].add(row["trip_group_id"])
        ship_splits[split].add(row["shipment_group_id"])

        # Hard eligibility check
        is_elig, reason = check_eligibility(row)
        assert is_elig, f"Row {idx} in eligible CSV failed check_eligibility: {reason}"
        assert row["vehicle_type_compatibility"] == 1
        assert row["cargo_compatibility"] == 1
        assert normalize_text(row["shipment_origin"]) == normalize_text(row["first_trip_destination"])
        assert normalize_text(row["shipment_destination"]) == normalize_text(row["first_trip_origin"])

        # Capacity & Ratio math checks
        expected_w_ratio = row["shipment_weight_kg"] / row["vehicle_max_weight_kg"]
        expected_v_ratio = row["shipment_volume_m3"] / row["vehicle_max_volume_m3"]
        assert 0.0 < row["weight_utilization_ratio"] <= 1.0
        assert 0.0 < row["volume_utilization_ratio"] <= 1.0
        assert abs(row["weight_utilization_ratio"] - expected_w_ratio) < 1e-5
        assert abs(row["volume_utilization_ratio"] - expected_v_ratio) < 1e-5

        # Timestamp ISO-8601 (+07:00) & Temporal consistency
        t_as_of = parse_iso_aware(row["prediction_as_of_at"], "prediction_as_of_at")
        t1_dep = parse_iso_aware(row["first_trip_planned_departure_at"], "first_trip_planned_departure_at")
        t1_arr = parse_iso_aware(row["first_trip_planned_arrival_at"], "first_trip_planned_arrival_at")
        est_t1_arr = parse_iso_aware(row["estimated_first_trip_arrival_at"], "estimated_first_trip_arrival_at")
        pickup_dt = parse_iso_aware(row["pickup_scheduled_at"], "pickup_scheduled_at")
        ret_dep = parse_iso_aware(row["estimated_return_departure_at"], "estimated_return_departure_at")
        ret_arr = parse_iso_aware(row["estimated_return_arrival_at"], "estimated_return_arrival_at")
        deadline_dt = parse_iso_aware(row["delivery_deadline_at"], "delivery_deadline_at")

        assert t1_arr == est_t1_arr
        assert t1_dep < est_t1_arr
        assert row["first_trip_status"] in ("scheduled", "in_transit"), (
            f"V1 pre-arrival scope forbids first_trip_status={row['first_trip_status']}"
        )
        assert t_as_of < est_t1_arr, (
            "Point-in-time violation: prediction_as_of_at must be strictly before estimated_first_trip_arrival_at"
        )
        if row["first_trip_status"] == "scheduled":
            assert t_as_of < t1_dep

        assert pickup_dt >= est_t1_arr
        assert ret_dep >= pickup_dt
        assert ret_dep >= est_t1_arr
        assert ret_arr > ret_dep
        assert deadline_dt >= ret_arr

        # Exact hour feature identities
        calc_lead = (pickup_dt - est_t1_arr).total_seconds() / 3600.0
        calc_turn = (ret_dep - est_t1_arr).total_seconds() / 3600.0
        calc_buf = (ret_dep - pickup_dt).total_seconds() / 3600.0
        calc_ret_dur = (ret_arr - ret_dep).total_seconds() / 3600.0
        calc_t1_dur = (t1_arr - t1_dep).total_seconds() / 3600.0
        calc_slack = (deadline_dt - ret_arr).total_seconds() / 3600.0

        assert abs(row["pickup_lead_time_hours"] - calc_lead) < 1e-4
        assert abs(row["turnaround_time_hours"] - calc_turn) < 1e-4
        assert abs(row["pickup_to_departure_buffer_hours"] - calc_buf) < 1e-4
        assert abs(row["estimated_return_duration_hours"] - calc_ret_dur) < 1e-4
        assert abs(calc_ret_dur - calc_t1_dur) < 1e-4, "Return duration proxy must match Trip 1 planned duration"
        assert abs(row["delivery_deadline_slack_hours"] - calc_slack) < 1e-4
        assert abs(row["turnaround_time_hours"] - (row["pickup_lead_time_hours"] + row["pickup_to_departure_buffer_hours"])) < 1e-4

        assert row["pickup_lead_time_hours"] >= MIN_PICKUP_LEAD_TIME_HOURS
        assert row["turnaround_time_hours"] >= MIN_TURNAROUND_HOURS
        assert row["pickup_to_departure_buffer_hours"] >= MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS
        assert row["delivery_deadline_slack_hours"] >= MIN_DEADLINE_SLACK_HOURS

        for k in numeric_feature_values:
            numeric_feature_values[k].append(float(row[k]))
        insp_set.add(row["vehicle_inspection_status"])

    # 3. Check Zero Cross-Split Leakage across ALL group identifiers
    for gmap_name, gmap in [
        ("scenario_group_id", split_groups),
        ("trip_group_id", trip_splits),
        ("shipment_group_id", ship_splits),
    ]:
        assert gmap["train"].isdisjoint(gmap["validation"]), f"{gmap_name} leaked train<->validation"
        assert gmap["train"].isdisjoint(gmap["test"]), f"{gmap_name} leaked train<->test"
        assert gmap["validation"].isdisjoint(gmap["test"]), f"{gmap_name} leaked validation<->test"

    # 4. Check split ratios & target balance
    total_rows = len(raw_eligible)
    train_share = split_counts["train"] / total_rows
    val_share = split_counts["validation"] / total_rows
    test_share = split_counts["test"] / total_rows
    assert 0.67 <= train_share <= 0.73, f"Train share out of range: {train_share:.4f}"
    assert 0.12 <= val_share <= 0.18, f"Validation share out of range: {val_share:.4f}"
    assert 0.12 <= test_share <= 0.18, f"Test share out of range: {test_share:.4f}"

    total_pos_rate = sum(split_pos.values()) / total_rows
    assert 0.35 <= total_pos_rate <= 0.65, f"Positive rate out of target 35-65%: {total_pos_rate:.4f}"

    # Verify variance > 0 in every declared ML feature
    feature_distributions: Dict[str, Dict[str, float]] = {}
    for col, vals in numeric_feature_values.items():
        stdev = statistics.pstdev(vals)
        assert stdev > 0, f"ML feature has zero variance: {col}"
        feature_distributions[col] = {
            "min": round(min(vals), 4),
            "max": round(max(vals), 4),
            "mean": round(statistics.mean(vals), 4),
            "stdev": round(stdev, 4),
        }
    assert len(insp_set) >= 2, "vehicle_inspection_status must vary in eligible dataset"

    # 5. Validate Ineligible Eligibility Test Dataset
    raw_ineligible = load_csv_rows(ineligible_path)
    assert len(raw_ineligible) >= 500, f"Expected >= 500 ineligible rows, got {len(raw_ineligible)}"
    assert list(raw_ineligible[0].keys()) == INELIGIBLE_CSV_COLUMNS, "Ineligible CSV headers mismatch"

    ineligible_reasons: Dict[str, int] = {}
    for idx, raw in enumerate(raw_ineligible):
        row = coerce_row_types(raw)
        assert int(raw["is_operationally_eligible"]) == 0
        is_elig, actual_reason = check_eligibility(row)
        assert not is_elig, f"Ineligible CSV row {idx} unexpectedly passed eligibility!"
        assert actual_reason == raw["eligibility_reason"], (
            f"Row {idx} mismatch: CSV reason={raw['eligibility_reason']} vs computed={actual_reason}"
        )
        ineligible_reasons[actual_reason] = ineligible_reasons.get(actual_reason, 0) + 1

    expected_failure_reasons = {
        "WEIGHT_OVERLOAD",
        "VOLUME_OVERLOAD",
        "ROUTE_MISMATCH",
        "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL",
        "PICKUP_AFTER_OR_TOO_CLOSE_TO_RETURN_DEPARTURE",
        "INSUFFICIENT_TURNAROUND_TIME",
        "DEADLINE_EXCEEDED",
        "VEHICLE_NOT_ACTIVE",
        "VEHICLE_NOT_ROADWORTHY",
        "VEHICLE_TYPE_MISMATCH",
        "CARGO_NOT_ALLOWED",
    }
    missing_reasons = expected_failure_reasons - set(ineligible_reasons.keys())
    assert not missing_reasons, f"Missing expected ineligible failure categories: {missing_reasons}"

    return {
        "eligible_rows": total_rows,
        "ineligible_rows": len(raw_ineligible),
        "positive_rate": round(total_pos_rate, 4),
        "split_shares": {
            "train": round(train_share, 4),
            "validation": round(val_share, 4),
            "test": round(test_share, 4),
        },
        "feature_distributions": feature_distributions,
        "ineligible_reason_counts": ineligible_reasons,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Nexus Opportunity Engine synthetic datasets.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    args = parser.parse_args()

    try:
        report = validate_all(args.data_dir)
    except AssertionError as exc:
        print(f"VALIDATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)

    print("ALL VALIDATIONS PASSED")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
