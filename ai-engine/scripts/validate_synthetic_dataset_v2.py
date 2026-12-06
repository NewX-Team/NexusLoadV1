#!/usr/bin/env python3
"""Automated mathematical, temporal, leakage, coverage, and inverted-U label validator for V2 datasets."""

from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Set

from generate_synthetic_dataset_v2 import (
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
    "fleet_tier",
    "corridor_tier",
    "pickup_lead_time_hours",
    "vehicle_type_compatibility",
    "cargo_compatibility",
    "provider_id",
    "requester_id",
    "booking_status",
    "agreed_price_idr",
    "actual_departure_at",
    "actual_arrival_at",
}


def parse_iso_aware(value: str, label: str) -> datetime:
    dt = datetime.fromisoformat(value)
    assert dt.tzinfo is not None, f"{label} must be timezone-aware ISO-8601"
    assert dt.utcoffset().total_seconds() == 7 * 3600, f"{label} must have +07:00 offset"
    return dt


def load_csv_rows(path: Path) -> List[Dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def coerce_row(raw: Dict[str, str]) -> Dict[str, Any]:
    return {
        **raw,
        "vehicle_max_weight_kg": float(raw["vehicle_max_weight_kg"]),
        "vehicle_max_volume_m3": float(raw["vehicle_max_volume_m3"]),
        "shipment_weight_kg": float(raw["shipment_weight_kg"]),
        "shipment_volume_m3": float(raw["shipment_volume_m3"]),
        "vehicle_type_compatibility": int(raw["vehicle_type_compatibility"]),
        "cargo_compatibility": int(raw["cargo_compatibility"]),
        "pickup_lead_time_hours": float(raw["pickup_lead_time_hours"]),
        "weight_utilization_ratio": float(raw["weight_utilization_ratio"]),
        "volume_utilization_ratio": float(raw["volume_utilization_ratio"]),
        "turnaround_time_hours": float(raw["turnaround_time_hours"]),
        "pickup_to_departure_buffer_hours": float(raw["pickup_to_departure_buffer_hours"]),
        "estimated_return_duration_hours": float(raw["estimated_return_duration_hours"]),
        "delivery_deadline_slack_hours": float(raw["delivery_deadline_slack_hours"]),
        "has_vehicle_preference": int(raw["has_vehicle_preference"]),
    }


def validate_v2(data_dir: Path) -> Dict[str, Any]:
    eligible_path = data_dir / "opportunity_eligible_v2.csv"
    ineligible_path = data_dir / "opportunity_ineligible_v2.csv"
    metadata_path = data_dir / "dataset_metadata_v2.json"

    for p in (eligible_path, ineligible_path, metadata_path):
        assert p.exists(), f"Missing V2 file: {p}"

    with metadata_path.open("r", encoding="utf-8") as f:
        metadata = json.load(f)

    assert metadata["ml_feature_columns"] == ML_FEATURE_COLUMNS
    for col in ML_FEATURE_COLUMNS:
        assert col not in FORBIDDEN_FEATURE_NAMES
        assert not col.endswith("_at")

    raw_eligible = load_csv_rows(eligible_path)
    assert 12000 <= len(raw_eligible) <= 15000, f"Expected 12k-15k rows, got {len(raw_eligible)}"
    assert list(raw_eligible[0].keys()) == ELIGIBLE_CSV_COLUMNS

    seen_pairs: Set[tuple] = set()
    split_groups: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    trip_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    ship_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    split_counts: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}
    split_pos: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}

    numeric_vals: Dict[str, List[float]] = {c: [] for c in ML_FEATURE_COLUMNS if c != "vehicle_inspection_status"}
    segment_counts = {"ultra_low_fill": 0, "long_haul_20h": 0, "near_full": 0, "long_turnaround_14h": 0, "special_heavy": 0}

    util_bins = {"<0.15": [], "0.50-0.85": [], ">0.90": []}
    turn_bins = {"1-2.5h": [], "4-12h": [], ">=20h": []}

    for idx, raw in enumerate(raw_eligible):
        row = coerce_row(raw)
        target = int(raw["opportunity_suitability"])
        assert target in (0, 1)

        assert row["first_trip_status"] in ("scheduled", "in_transit")
        assert row["shipment_status"] in ACTUAL_SHIPMENT_STATUSES
        assert row["vehicle_status"] in ACTUAL_VEHICLE_STATUSES
        assert row["vehicle_inspection_status"] in ACTUAL_INSPECTION_STATUSES

        pair = (row["trip_group_id"], row["shipment_group_id"])
        assert pair not in seen_pairs, f"Duplicate pair: {pair}"
        seen_pairs.add(pair)

        split = row["split"]
        assert split in ("train", "validation", "test")
        split_counts[split] += 1
        split_pos[split] += target
        split_groups[split].add(row["scenario_group_id"])
        trip_splits[split].add(row["trip_group_id"])
        ship_splits[split].add(row["shipment_group_id"])

        ok, reason = check_eligibility(row)
        assert ok, f"Row {idx} failed eligibility: {reason}"
        assert row["vehicle_type_compatibility"] == 1
        assert row["cargo_compatibility"] == 1
        assert normalize_text(row["shipment_origin"]) == normalize_text(row["first_trip_destination"])
        assert normalize_text(row["shipment_destination"]) == normalize_text(row["first_trip_origin"])

        expected_w = row["shipment_weight_kg"] / row["vehicle_max_weight_kg"]
        expected_v = row["shipment_volume_m3"] / row["vehicle_max_volume_m3"]
        assert 0.0 < row["weight_utilization_ratio"] <= 1.0
        assert 0.0 < row["volume_utilization_ratio"] <= 1.0
        assert abs(row["weight_utilization_ratio"] - expected_w) < 1e-5
        assert abs(row["volume_utilization_ratio"] - expected_v) < 1e-5

        t_as_of = parse_iso_aware(row["prediction_as_of_at"], "prediction_as_of_at")
        t1_dep = parse_iso_aware(row["first_trip_planned_departure_at"], "first_trip_planned_departure_at")
        t1_arr = parse_iso_aware(row["first_trip_planned_arrival_at"], "first_trip_planned_arrival_at")
        est_t1_arr = parse_iso_aware(row["estimated_first_trip_arrival_at"], "estimated_first_trip_arrival_at")
        pickup_dt = parse_iso_aware(row["pickup_scheduled_at"], "pickup_scheduled_at")
        ret_dep = parse_iso_aware(row["estimated_return_departure_at"], "estimated_return_departure_at")
        ret_arr = parse_iso_aware(row["estimated_return_arrival_at"], "estimated_return_arrival_at")
        deadline_dt = parse_iso_aware(row["delivery_deadline_at"], "delivery_deadline_at")

        assert t1_arr == est_t1_arr and t1_dep < est_t1_arr
        assert t_as_of < est_t1_arr
        if row["first_trip_status"] == "scheduled":
            assert t_as_of < t1_dep
        assert pickup_dt >= est_t1_arr
        assert ret_dep >= pickup_dt and ret_arr > ret_dep and deadline_dt >= ret_arr

        calc_lead = (pickup_dt - est_t1_arr).total_seconds() / 3600.0
        calc_turn = (ret_dep - est_t1_arr).total_seconds() / 3600.0
        calc_buf = (ret_dep - pickup_dt).total_seconds() / 3600.0
        calc_dur = (ret_arr - ret_dep).total_seconds() / 3600.0
        calc_slack = (deadline_dt - ret_arr).total_seconds() / 3600.0

        assert abs(row["pickup_lead_time_hours"] - calc_lead) < 1e-4
        assert abs(row["turnaround_time_hours"] - calc_turn) < 1e-4
        assert abs(row["pickup_to_departure_buffer_hours"] - calc_buf) < 1e-4
        assert abs(row["estimated_return_duration_hours"] - calc_dur) < 1e-4
        assert abs(row["delivery_deadline_slack_hours"] - calc_slack) < 1e-4
        assert abs(row["turnaround_time_hours"] - (row["pickup_lead_time_hours"] + row["pickup_to_departure_buffer_hours"])) < 1e-4

        assert row["pickup_lead_time_hours"] >= MIN_PICKUP_LEAD_TIME_HOURS
        assert row["turnaround_time_hours"] >= MIN_TURNAROUND_HOURS
        assert row["pickup_to_departure_buffer_hours"] >= MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS
        assert row["delivery_deadline_slack_hours"] >= MIN_DEADLINE_SLACK_HOURS

        for k in numeric_vals:
            numeric_vals[k].append(float(row[k]))

        u_avg = 0.5 * (row["weight_utilization_ratio"] + row["volume_utilization_ratio"])
        if row["weight_utilization_ratio"] < 0.12 or row["volume_utilization_ratio"] < 0.12:
            segment_counts["ultra_low_fill"] += 1
        if row["estimated_return_duration_hours"] >= 20.0:
            segment_counts["long_haul_20h"] += 1
        if row["weight_utilization_ratio"] >= 0.85 or row["volume_utilization_ratio"] >= 0.85:
            segment_counts["near_full"] += 1
        if row["turnaround_time_hours"] >= 14.0:
            segment_counts["long_turnaround_14h"] += 1
        if row["fleet_tier"] == "special_heavy":
            segment_counts["special_heavy"] += 1

        if u_avg < 0.15:
            util_bins["<0.15"].append(target)
        elif 0.50 <= u_avg <= 0.85:
            util_bins["0.50-0.85"].append(target)
        elif u_avg > 0.90:
            util_bins[">0.90"].append(target)

        if row["turnaround_time_hours"] < 2.5:
            turn_bins["1-2.5h"].append(target)
        elif 4.0 <= row["turnaround_time_hours"] <= 12.0:
            turn_bins["4-12h"].append(target)
        elif row["turnaround_time_hours"] >= 20.0:
            turn_bins[">=20h"].append(target)

    # Zero cross-split leakage
    for gname, gmap in [("scenario_group_id", split_groups), ("trip_group_id", trip_splits), ("shipment_group_id", ship_splits)]:
        assert gmap["train"].isdisjoint(gmap["validation"]), f"{gname} leaked train<->val"
        assert gmap["train"].isdisjoint(gmap["test"]), f"{gname} leaked train<->test"
        assert gmap["validation"].isdisjoint(gmap["test"]), f"{gname} leaked val<->test"

    total_rows = len(raw_eligible)
    pos_rate = sum(split_pos.values()) / total_rows
    assert 0.45 <= pos_rate <= 0.55, f"Positive rate {pos_rate:.4f} outside 45%-55% target"

    # Verify inverted-U shapes truly exist in simulated labels
    mid_util_rate = statistics.mean(util_bins["0.50-0.85"])
    low_util_rate = statistics.mean(util_bins["<0.15"])
    high_util_rate = statistics.mean(util_bins[">0.90"])
    assert mid_util_rate > low_util_rate and mid_util_rate > high_util_rate, (
        f"Expected inverted-U utilization: mid={mid_util_rate:.3f}, low={low_util_rate:.3f}, high={high_util_rate:.3f}"
    )

    mid_turn_rate = statistics.mean(turn_bins["4-12h"])
    short_turn_rate = statistics.mean(turn_bins["1-2.5h"])
    long_turn_rate = statistics.mean(turn_bins[">=20h"])
    assert mid_turn_rate > short_turn_rate and mid_turn_rate > long_turn_rate, (
        f"Expected inverted-U turnaround: mid={mid_turn_rate:.3f}, short={short_turn_rate:.3f}, long={long_turn_rate:.3f}"
    )

    # Verify V2 expanded coverage bounds cover the real A & B test scenario natively!
    assert min(numeric_vals["weight_utilization_ratio"]) <= 0.011111
    assert min(numeric_vals["volume_utilization_ratio"]) <= 0.09
    assert max(numeric_vals["estimated_return_duration_hours"]) >= 24.0
    assert max(numeric_vals["delivery_deadline_slack_hours"]) >= 36.0
    assert max(numeric_vals["turnaround_time_hours"]) >= 24.0
    assert max(numeric_vals["pickup_to_departure_buffer_hours"]) >= 8.0

    # Validate Ineligible V2 CSV
    raw_ineligible = load_csv_rows(ineligible_path)
    assert len(raw_ineligible) >= 1000
    assert list(raw_ineligible[0].keys()) == INELIGIBLE_CSV_COLUMNS
    for idx, raw in enumerate(raw_ineligible):
        row = coerce_row(raw)
        assert int(raw["is_operationally_eligible"]) == 0
        ok, actual_reason = check_eligibility(row)
        assert not ok and actual_reason == raw["eligibility_reason"]

    return {
        "eligible_rows": total_rows,
        "ineligible_rows": len(raw_ineligible),
        "positive_rate": round(pos_rate, 4),
        "split_shares": {k: round(v / total_rows, 4) for k, v in split_counts.items()},
        "segment_counts": segment_counts,
        "inverted_u_checks": {
            "utilization": {k: round(statistics.mean(v), 4) for k, v in util_bins.items()},
            "turnaround": {k: round(statistics.mean(v), 4) for k, v in turn_bins.items()},
        },
        "feature_ranges": {
            k: {"min": round(min(v), 6), "max": round(max(v), 6), "nunique": len(set(v))}
            for k, v in numeric_vals.items()
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Nexus Opportunity Engine V2 synthetic datasets.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    args = parser.parse_args()

    try:
        report = validate_v2(args.data_dir)
    except AssertionError as exc:
        print(f"V2 VALIDATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)

    print("ALL V2 VALIDATIONS PASSED")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
