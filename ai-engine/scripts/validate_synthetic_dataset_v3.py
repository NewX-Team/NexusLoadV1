#!/usr/bin/env python3
"""Automated quality, leakage, distribution, de-domination, and label-shape validator for V3A datasets."""

from __future__ import annotations

import argparse
import csv
import json
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Set

from sklearn.metrics import roc_auc_score

from generate_synthetic_dataset_v3 import (
    ACTUAL_INSPECTION_STATUSES,
    ACTUAL_SHIPMENT_STATUSES,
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
    "scenario_regime",
    "pickup_lead_time_hours",
    "vehicle_type_compatibility",
    "cargo_compatibility",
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


def validate_v3(data_dir: Path) -> Dict[str, Any]:
    eligible_path = data_dir / "opportunity_eligible_v3.csv"
    ineligible_path = data_dir / "opportunity_ineligible_v3.csv"
    metadata_path = data_dir / "dataset_metadata_v3.json"

    for p in (eligible_path, ineligible_path, metadata_path):
        assert p.exists(), f"Missing V3 file: {p}"

    with metadata_path.open("r", encoding="utf-8") as f:
        metadata = json.load(f)

    assert metadata["ml_feature_columns"] == ML_FEATURE_COLUMNS
    for col in ML_FEATURE_COLUMNS:
        assert col not in FORBIDDEN_FEATURE_NAMES
        assert not col.endswith("_at")

    raw_eligible = load_csv_rows(eligible_path)
    assert 14000 <= len(raw_eligible) <= 16000, f"Expected 14k-16k rows, got {len(raw_eligible)}"
    assert list(raw_eligible[0].keys()) == ELIGIBLE_CSV_COLUMNS

    seen_pairs: Set[tuple] = set()
    split_groups: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    trip_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    ship_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    split_counts: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}
    split_pos: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}

    numeric_vals: Dict[str, List[float]] = {
        c: [] for c in ML_FEATURE_COLUMNS if c != "vehicle_inspection_status"
    }
    segment_counts = {
        "ultra_low_fill": 0,
        "tight_rel_slack_0_25": 0,
        "pickup_buffer_2h": 0,
        "insp_needs_attention": 0,
        "corridor_cross_island": 0,
        "near_full": 0,
        "long_turnaround_14h": 0,
        "special_heavy": 0,
    }
    util_bins = {"<0.15": [], "0.50-0.85": [], ">0.90": []}
    turn_bins = {"1-2.5h": [], "4-12h": [], ">=20h": []}

    targets: List[int] = []
    slacks: List[float] = []

    for idx, raw in enumerate(raw_eligible):
        row = coerce_row(raw)
        target = int(raw["opportunity_suitability"])
        assert target in (0, 1)
        targets.append(target)
        slacks.append(row["delivery_deadline_slack_hours"])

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
        assert pickup_dt >= est_t1_arr and ret_dep >= pickup_dt and ret_arr > ret_dep and deadline_dt >= ret_arr
        assert row["pickup_lead_time_hours"] >= MIN_PICKUP_LEAD_TIME_HOURS
        assert row["turnaround_time_hours"] >= MIN_TURNAROUND_HOURS
        assert row["pickup_to_departure_buffer_hours"] >= MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS
        assert row["delivery_deadline_slack_hours"] >= MIN_DEADLINE_SLACK_HOURS

        for k in numeric_vals:
            numeric_vals[k].append(float(row[k]))

        rel_slack = row["delivery_deadline_slack_hours"] / max(row["estimated_return_duration_hours"], 1.0)
        u_avg = 0.5 * (row["weight_utilization_ratio"] + row["volume_utilization_ratio"])

        if row["weight_utilization_ratio"] < 0.12 or row["volume_utilization_ratio"] < 0.12:
            segment_counts["ultra_low_fill"] += 1
        if rel_slack < 0.25:
            segment_counts["tight_rel_slack_0_25"] += 1
        if abs(row["pickup_to_departure_buffer_hours"] - 2.0) < 1e-6:
            segment_counts["pickup_buffer_2h"] += 1
        if row["vehicle_inspection_status"] == "needs_attention":
            segment_counts["insp_needs_attention"] += 1
        if row["corridor_tier"] == "cross_island":
            segment_counts["corridor_cross_island"] += 1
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

    # Verify V3A operational alignment & regime coverage
    buf_2h_share = segment_counts["pickup_buffer_2h"] / total_rows
    tight_rel_share = segment_counts["tight_rel_slack_0_25"] / total_rows
    ultra_low_share = segment_counts["ultra_low_fill"] / total_rows
    assert buf_2h_share >= 0.55, f"Expected >=55% rows at 2.0h buffer, got {buf_2h_share:.3f}"
    assert tight_rel_share >= 0.20, f"Expected >=20% tight_rel_slack <0.25, got {tight_rel_share:.3f}"
    assert ultra_low_share >= 0.20, f"Expected >=20% ultra_low_fill, got {ultra_low_share:.3f}"

    # Verify inverted-U shapes
    mid_util = statistics.mean(util_bins["0.50-0.85"])
    low_util = statistics.mean(util_bins["<0.15"])
    high_util = statistics.mean(util_bins[">0.90"])
    assert mid_util > low_util and mid_util > high_util, (
        f"Expected inverted-U utilization: mid={mid_util:.3f}, low={low_util:.3f}, high={high_util:.3f}"
    )

    mid_turn = statistics.mean(turn_bins["4-12h"])
    short_turn = statistics.mean(turn_bins["1-2.5h"])
    long_turn = statistics.mean(turn_bins[">=20h"])
    assert mid_turn > short_turn and mid_turn > long_turn, (
        f"Expected inverted-U turnaround: mid={mid_turn:.3f}, short={short_turn:.3f}, long={long_turn:.3f}"
    )

    # Verify deadline slack single-feature dominance is bounded (strictly lower than V2's 0.7041)
    single_slack_auc = float(roc_auc_score(targets, slacks))
    assert single_slack_auc < 0.68, (
        f"Deadline slack single-feature AUC still too dominant: {single_slack_auc:.4f}"
    )

    # Ineligible validation
    raw_ineligible = load_csv_rows(ineligible_path)
    assert len(raw_ineligible) == 1500
    assert list(raw_ineligible[0].keys()) == INELIGIBLE_CSV_COLUMNS
    for idx, raw in enumerate(raw_ineligible):
        row = coerce_row(raw)
        assert int(raw["is_operationally_eligible"]) == 0
        ok, _ = check_eligibility(row)
        assert not ok, f"Ineligible row {idx} passed check_eligibility"

    return {
        "eligible_rows": total_rows,
        "ineligible_rows": len(raw_ineligible),
        "positive_rate": round(pos_rate, 4),
        "split_shares": {k: round(v / total_rows, 4) for k, v in split_counts.items()},
        "segment_counts": segment_counts,
        "segment_shares": {
            "pickup_buffer_2h": round(buf_2h_share, 4),
            "tight_rel_slack_0_25": round(tight_rel_share, 4),
            "ultra_low_fill": round(ultra_low_share, 4),
        },
        "single_slack_roc_auc": round(single_slack_auc, 4),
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
    parser = argparse.ArgumentParser(description="Validate Nexus Opportunity Engine V3A datasets.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    args = parser.parse_args()

    try:
        report = validate_v3(args.data_dir)
    except AssertionError as exc:
        print(f"V3 VALIDATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)

    print("ALL V3 VALIDATIONS PASSED")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
