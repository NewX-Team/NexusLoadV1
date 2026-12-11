#!/usr/bin/env python3
"""Strict automated validator for Nexus Opportunity Engine V3B synthetic datasets.

Checks:
- Schema, column contracts, data types, missing/NaN/Inf values
- Hard operational eligibility constraints & timestamp ordering
- Expanded V3B domain coverage (turnaround up to 72h, dense 1-2.5h & 24-72h,
  deadlines 0-0.5h & rel_slack < 0.08 / < 0.15 across short & long trips,
  ultra-low < 0.12, near-full 0.94-1.00, imbalance >= 0.50, inspection classes
  in both ordinary and compound scenarios, and all 6 compound risk mixes)
- Target distribution, single-feature non-dominance, and domain curve sanity
- Group integrity, candidate diversity, zero cross-split group/ID/row leakage
- End-to-end deterministic reproducibility against master_seed

Fails with non-zero exit code if any mandatory check is violated.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

from sklearn.metrics import roc_auc_score

from generate_synthetic_dataset_v3b import (
    ACTUAL_INSPECTION_STATUSES,
    ACTUAL_SHIPMENT_STATUSES,
    ACTUAL_VEHICLE_STATUSES,
    DATASET_VERSION,
    ELIGIBLE_CSV_COLUMNS,
    ELIGIBLE_INSPECTION_STATUSES,
    INELIGIBLE_CSV_COLUMNS,
    MAX_TURNAROUND_HOURS,
    MIN_DEADLINE_SLACK_HOURS,
    MIN_PICKUP_LEAD_TIME_HOURS,
    MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS,
    MIN_TURNAROUND_HOURS,
    ML_FEATURE_COLUMNS,
    TARGET_COLUMN,
    TARGET_SEMANTICS,
    check_eligibility,
    generate_eligible_dataset_v3b,
    generate_ineligible_dataset_v3b,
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
    "scenario_profile",
    "pickup_lead_time_hours",
    "vehicle_type_compatibility",
    "cargo_compatibility",
}


def parse_iso_aware(value: str, label: str) -> datetime:
    assert value is not None and str(value).strip() != "", f"{label} is empty"
    dt = datetime.fromisoformat(value)
    assert dt.tzinfo is not None, f"{label} must be timezone-aware ISO-8601"
    offset = dt.utcoffset()
    assert offset is not None and offset.total_seconds() == 7 * 3600, (
        f"{label} must have +07:00 offset"
    )
    return dt


def parse_finite_float(raw_val: Any, field: str, row_idx: int) -> float:
    assert raw_val is not None and str(raw_val).strip() != "", (
        f"Row {row_idx} missing value for '{field}'"
    )
    val = float(raw_val)
    assert math.isfinite(val), f"Row {row_idx} non-finite float in '{field}': {raw_val}"
    return val


def parse_int(raw_val: Any, field: str, row_idx: int) -> int:
    assert raw_val is not None and str(raw_val).strip() != "", (
        f"Row {row_idx} missing value for '{field}'"
    )
    return int(raw_val)


def load_csv_rows(path: Path) -> List[Dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def coerce_row(raw: Dict[str, str], row_idx: int, require_target: bool) -> Dict[str, Any]:
    for col in raw:
        # shipment_required_vehicle_type may intentionally be "" when no preference
        if col != "shipment_required_vehicle_type":
            assert raw[col] is not None and str(raw[col]).strip() != "", (
                f"Row {row_idx} has missing/blank column '{col}'"
            )

    coerced: Dict[str, Any] = {
        **raw,
        "vehicle_max_weight_kg": parse_finite_float(raw["vehicle_max_weight_kg"], "vehicle_max_weight_kg", row_idx),
        "vehicle_max_volume_m3": parse_finite_float(raw["vehicle_max_volume_m3"], "vehicle_max_volume_m3", row_idx),
        "shipment_weight_kg": parse_finite_float(raw["shipment_weight_kg"], "shipment_weight_kg", row_idx),
        "shipment_volume_m3": parse_finite_float(raw["shipment_volume_m3"], "shipment_volume_m3", row_idx),
        "vehicle_type_compatibility": parse_int(raw["vehicle_type_compatibility"], "vehicle_type_compatibility", row_idx),
        "cargo_compatibility": parse_int(raw["cargo_compatibility"], "cargo_compatibility", row_idx),
        "pickup_lead_time_hours": parse_finite_float(raw["pickup_lead_time_hours"], "pickup_lead_time_hours", row_idx),
        "weight_utilization_ratio": parse_finite_float(raw["weight_utilization_ratio"], "weight_utilization_ratio", row_idx),
        "volume_utilization_ratio": parse_finite_float(raw["volume_utilization_ratio"], "volume_utilization_ratio", row_idx),
        "turnaround_time_hours": parse_finite_float(raw["turnaround_time_hours"], "turnaround_time_hours", row_idx),
        "pickup_to_departure_buffer_hours": parse_finite_float(raw["pickup_to_departure_buffer_hours"], "pickup_to_departure_buffer_hours", row_idx),
        "estimated_return_duration_hours": parse_finite_float(raw["estimated_return_duration_hours"], "estimated_return_duration_hours", row_idx),
        "delivery_deadline_slack_hours": parse_finite_float(raw["delivery_deadline_slack_hours"], "delivery_deadline_slack_hours", row_idx),
        "has_vehicle_preference": parse_int(raw["has_vehicle_preference"], "has_vehicle_preference", row_idx),
    }
    if require_target:
        coerced[TARGET_COLUMN] = parse_int(raw[TARGET_COLUMN], TARGET_COLUMN, row_idx)
    return coerced


def validate_v3b(data_dir: Path, verify_reproducibility: bool = True) -> Dict[str, Any]:
    eligible_path = data_dir / "opportunity_eligible_v3b.csv"
    ineligible_path = data_dir / "opportunity_ineligible_v3b.csv"
    metadata_path = data_dir / "dataset_metadata_v3b.json"

    for p in (eligible_path, ineligible_path, metadata_path):
        assert p.is_file(), f"Missing V3B file: {p}"

    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    assert metadata.get("dataset_version") == DATASET_VERSION, (
        f"Expected dataset_version={DATASET_VERSION}, got {metadata.get('dataset_version')}"
    )
    assert metadata.get("target_column") == TARGET_COLUMN
    assert metadata.get("target_semantics") == TARGET_SEMANTICS
    assert metadata.get("ml_feature_columns") == ML_FEATURE_COLUMNS
    for col in ML_FEATURE_COLUMNS:
        assert col not in FORBIDDEN_FEATURE_NAMES, f"Forbidden column leaked into ML features: {col}"
        assert not col.endswith("_at"), f"Timestamp column leaked into ML features: {col}"

    disclaimer_lower = str(metadata.get("simulation_disclaimer", "")).lower()
    assert "not real booking" in disclaimer_lower and "not real-world" in disclaimer_lower

    raw_eligible = load_csv_rows(eligible_path)
    assert len(raw_eligible) >= 15000, f"Expected >= 15,000 eligible rows, got {len(raw_eligible)}"
    assert list(raw_eligible[0].keys()) == ELIGIBLE_CSV_COLUMNS, "Eligible CSV column mismatch"

    seen_pairs: Set[Tuple[str, str]] = set()
    split_groups: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    trip_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    ship_splits: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    feature_sigs_by_split: Dict[str, Set[Tuple[Any, ...]]] = {"train": set(), "validation": set(), "test": set()}

    split_counts: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}
    split_pos: Dict[str, int] = {"train": 0, "validation": 0, "test": 0}
    group_rows_map: Dict[str, List[Dict[str, Any]]] = {}

    numeric_vals: Dict[str, List[float]] = {
        c: [] for c in ML_FEATURE_COLUMNS if c != "vehicle_inspection_status"
    }
    insp_ordinary_counts: Dict[str, int] = {k: 0 for k in ELIGIBLE_INSPECTION_STATUSES}
    insp_compound_counts: Dict[str, int] = {k: 0 for k in ELIGIBLE_INSPECTION_STATUSES}

    coverage = {
        "turnaround_1_to_2_5h": 0,
        "turnaround_24_to_72h": 0,
        "turnaround_above_36h": 0,
        "slack_0_to_0_5h": 0,
        "rel_slack_below_0_08": 0,
        "rel_slack_below_0_15": 0,
        "rel_slack_below_0_25": 0,
        "tight_slack_short_trip_6h": 0,
        "tight_slack_long_trip_12h": 0,
        "pickup_buffer_2h": 0,
        "ultra_low_fill_below_0_12": 0,
        "near_full_0_94_to_1_00": 0,
        "weight_volume_imbalance_0_50": 0,
        "compound_tight_deadline_long_turnaround": 0,
        "compound_tight_deadline_short_turnaround": 0,
        "compound_near_full_needs_attention": 0,
        "compound_high_util_long_trip": 0,
        "compound_imbalance_tight_deadline": 0,
        "compound_low_util_long_turnaround": 0,
    }

    util_bins: Dict[str, List[int]] = {"<0.12": [], "0.50-0.84": [], ">=0.94": []}
    turn_bins: Dict[str, List[int]] = {"1-2.5h": [], "4-12h": [], "24-72h": []}
    targets: List[int] = []

    for idx, raw in enumerate(raw_eligible):
        row = coerce_row(raw, idx, require_target=True)
        target = row[TARGET_COLUMN]
        assert target in (0, 1), f"Invalid target value at row {idx}: {target}"
        targets.append(target)

        assert row["first_trip_status"] in ("scheduled", "in_transit")
        assert row["shipment_status"] in ACTUAL_SHIPMENT_STATUSES
        assert row["vehicle_status"] in ACTUAL_VEHICLE_STATUSES
        assert row["vehicle_inspection_status"] in ELIGIBLE_INSPECTION_STATUSES
        assert row["has_vehicle_preference"] in (0, 1)

        assert 0.0 < row["weight_utilization_ratio"] <= 1.0
        assert 0.0 < row["volume_utilization_ratio"] <= 1.0
        assert MIN_TURNAROUND_HOURS <= row["turnaround_time_hours"] <= MAX_TURNAROUND_HOURS
        assert row["pickup_to_departure_buffer_hours"] >= MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS
        assert row["estimated_return_duration_hours"] > 0.0
        assert row["delivery_deadline_slack_hours"] >= MIN_DEADLINE_SLACK_HOURS

        pair = (row["trip_group_id"], row["shipment_group_id"])
        assert pair not in seen_pairs, f"Duplicate (trip_group_id, shipment_group_id): {pair}"
        seen_pairs.add(pair)

        split = row["split"]
        assert split in ("train", "validation", "test"), f"Invalid split '{split}' at row {idx}"
        split_counts[split] += 1
        split_pos[split] += target
        split_groups[split].add(row["scenario_group_id"])
        trip_splits[split].add(row["trip_group_id"])
        ship_splits[split].add(row["shipment_group_id"])
        feature_sigs_by_split[split].add(tuple(row[c] for c in ML_FEATURE_COLUMNS))
        group_rows_map.setdefault(row["scenario_group_id"], []).append(row)

        ok, reason = check_eligibility(row)
        assert ok, f"Eligible row {idx} failed check_eligibility: {reason}"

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

        for k in numeric_vals:
            numeric_vals[k].append(float(row[k]))

        w = row["weight_utilization_ratio"]
        v = row["volume_utilization_ratio"]
        u_avg = 0.5 * (w + v)
        u_imb = abs(w - v)
        u_max = max(w, v)
        turn = row["turnaround_time_hours"]
        buf = row["pickup_to_departure_buffer_hours"]
        dur = row["estimated_return_duration_hours"]
        slack = row["delivery_deadline_slack_hours"]
        rel_s = slack / max(dur, 1.0)
        insp = row["vehicle_inspection_status"]

        is_tight = (slack <= 0.5) or (rel_s < 0.15)
        is_long_turn = turn >= 24.0
        is_short_turn = turn <= 2.5

        if 1.0 <= turn <= 2.5:
            coverage["turnaround_1_to_2_5h"] += 1
        if 24.0 <= turn <= 72.0:
            coverage["turnaround_24_to_72h"] += 1
        if turn > 36.0:
            coverage["turnaround_above_36h"] += 1
        if slack <= 0.5:
            coverage["slack_0_to_0_5h"] += 1
        if rel_s < 0.08:
            coverage["rel_slack_below_0_08"] += 1
        if rel_s < 0.15:
            coverage["rel_slack_below_0_15"] += 1
        if rel_s < 0.25:
            coverage["rel_slack_below_0_25"] += 1
        if is_tight and dur <= 6.0:
            coverage["tight_slack_short_trip_6h"] += 1
        if is_tight and dur >= 12.0:
            coverage["tight_slack_long_trip_12h"] += 1
        if abs(buf - 2.0) < 1e-6:
            coverage["pickup_buffer_2h"] += 1
        if w < 0.12 or v < 0.12:
            coverage["ultra_low_fill_below_0_12"] += 1
        if u_max >= 0.94:
            coverage["near_full_0_94_to_1_00"] += 1
        if u_imb >= 0.50:
            coverage["weight_volume_imbalance_0_50"] += 1

        compound_hits = 0
        if is_tight and is_long_turn:
            coverage["compound_tight_deadline_long_turnaround"] += 1
            compound_hits += 1
        if is_tight and is_short_turn:
            coverage["compound_tight_deadline_short_turnaround"] += 1
            compound_hits += 1
        if u_max >= 0.94 and insp == "needs_attention":
            coverage["compound_near_full_needs_attention"] += 1
            compound_hits += 1
        if u_max >= 0.85 and dur >= 20.0:
            coverage["compound_high_util_long_trip"] += 1
            compound_hits += 1
        if u_imb >= 0.50 and is_tight:
            coverage["compound_imbalance_tight_deadline"] += 1
            compound_hits += 1
        if u_avg < 0.15 and is_long_turn:
            coverage["compound_low_util_long_turnaround"] += 1
            compound_hits += 1

        if compound_hits > 0 or str(row["scenario_profile"]).startswith("compound_"):
            insp_compound_counts[insp] += 1
        else:
            insp_ordinary_counts[insp] += 1

        if u_avg < 0.12:
            util_bins["<0.12"].append(target)
        elif 0.50 <= u_avg <= 0.84:
            util_bins["0.50-0.84"].append(target)
        elif u_avg >= 0.94:
            util_bins[">=0.94"].append(target)

        if turn <= 2.5:
            turn_bins["1-2.5h"].append(target)
        elif 4.0 <= turn <= 12.0:
            turn_bins["4-12h"].append(target)
        elif turn >= 24.0:
            turn_bins["24-72h"].append(target)

    # 1. Cross-split leakage checks (IDs + exact 8-feature duplicate rows)
    for gname, gmap in [
        ("scenario_group_id", split_groups),
        ("trip_group_id", trip_splits),
        ("shipment_group_id", ship_splits),
    ]:
        assert gmap["train"].isdisjoint(gmap["validation"]), f"{gname} leaked train<->validation"
        assert gmap["train"].isdisjoint(gmap["test"]), f"{gname} leaked train<->test"
        assert gmap["validation"].isdisjoint(gmap["test"]), f"{gname} leaked validation<->test"

    assert feature_sigs_by_split["train"].isdisjoint(feature_sigs_by_split["validation"]), (
        "Exact 8-feature duplicates found between train and validation"
    )
    assert feature_sigs_by_split["train"].isdisjoint(feature_sigs_by_split["test"]), (
        "Exact 8-feature duplicates found between train and test"
    )
    assert feature_sigs_by_split["validation"].isdisjoint(feature_sigs_by_split["test"]), (
        "Exact 8-feature duplicates found between validation and test"
    )

    # 2. Group consistency & intra-group candidate diversity
    mixed_groups = 0
    group_sizes: List[int] = []
    for gid, grows in group_rows_map.items():
        group_sizes.append(len(grows))
        if len(grows) >= 2:
            # Shared trip context must stay consistent inside scenario group
            insps = {r["vehicle_inspection_status"] for r in grows}
            durs = {r["estimated_return_duration_hours"] for r in grows}
            assert len(insps) == 1, f"Inconsistent inspection status inside group {gid}: {insps}"
            assert len(durs) == 1, f"Inconsistent return duration inside group {gid}: {durs}"
            unique_feats = {tuple(r[c] for c in ML_FEATURE_COLUMNS) for r in grows}
            assert len(unique_feats) >= 2, f"Zero candidate diversity inside group {gid}"
        if len({r[TARGET_COLUMN] for r in grows}) > 1:
            mixed_groups += 1

    mean_group_size = statistics.mean(group_sizes)
    assert mean_group_size >= 3.5, f"Mean group size too small: {mean_group_size:.2f}"
    mixed_group_ratio = mixed_groups / len(group_rows_map)
    assert mixed_group_ratio >= 0.55, f"Too few mixed-outcome scenario groups: {mixed_group_ratio:.3f}"

    # 3. Domain coverage & extreme boundary requirements
    total_rows = len(raw_eligible)
    turn_min = min(numeric_vals["turnaround_time_hours"])
    turn_max = max(numeric_vals["turnaround_time_hours"])
    assert turn_min <= 1.25, f"Missing short turnaround near 1h (min={turn_min})"
    assert turn_max >= 71.0, f"Turnaround must extend up to ~72h (max={turn_max})"

    for insp in ELIGIBLE_INSPECTION_STATUSES:
        assert insp_ordinary_counts[insp] >= 500, f"Low ordinary count for inspection={insp}"
        assert insp_compound_counts[insp] >= 250, f"Low compound count for inspection={insp}"

    required_minimums = {
        "turnaround_1_to_2_5h": 1500,
        "turnaround_24_to_72h": 2500,
        "turnaround_above_36h": 1500,
        "slack_0_to_0_5h": 1200,
        "rel_slack_below_0_08": 1500,
        "rel_slack_below_0_15": 2500,
        "tight_slack_short_trip_6h": 400,
        "tight_slack_long_trip_12h": 1000,
        "pickup_buffer_2h": 6000,
        "ultra_low_fill_below_0_12": 2000,
        "near_full_0_94_to_1_00": 1500,
        "weight_volume_imbalance_0_50": 1200,
        "compound_tight_deadline_long_turnaround": 250,
        "compound_tight_deadline_short_turnaround": 250,
        "compound_near_full_needs_attention": 250,
        "compound_high_util_long_trip": 400,
        "compound_imbalance_tight_deadline": 250,
        "compound_low_util_long_turnaround": 250,
    }
    for key, min_req in required_minimums.items():
        assert coverage[key] >= min_req, (
            f"Insufficient coverage for '{key}': got {coverage[key]}, required >= {min_req}"
        )

    # 4. Target distribution & non-triviality checks
    pos_rate = sum(split_pos.values()) / total_rows
    assert 0.35 <= pos_rate <= 0.65, f"Positive rate {pos_rate:.4f} outside healthy [0.35, 0.65]"
    for sp in ("train", "validation", "test"):
        sp_rate = split_pos[sp] / split_counts[sp]
        assert abs(sp_rate - pos_rate) <= 0.03, f"Split '{sp}' positive rate {sp_rate:.4f} drifted from overall {pos_rate:.4f}"

    # Single-feature AUCs must stay below trivial predictability threshold (<0.72)
    single_feature_aucs: Dict[str, float] = {}
    for col, vals in numeric_vals.items():
        auc = float(roc_auc_score(targets, vals))
        sym_auc = max(auc, 1.0 - auc)
        single_feature_aucs[col] = round(sym_auc, 4)
        assert sym_auc < 0.72, f"Single feature '{col}' trivially dominates target (AUC={sym_auc:.4f})"

    # Inverted-U shape checks
    mid_u = statistics.mean(util_bins["0.50-0.84"])
    low_u = statistics.mean(util_bins["<0.12"])
    full_u = statistics.mean(util_bins[">=0.94"])
    assert mid_u > low_u and mid_u > full_u, (
        f"Expected inverted-U utilization: mid={mid_u:.3f}, low={low_u:.3f}, >=0.94={full_u:.3f}"
    )

    mid_t = statistics.mean(turn_bins["4-12h"])
    short_t = statistics.mean(turn_bins["1-2.5h"])
    long_t = statistics.mean(turn_bins["24-72h"])
    assert mid_t > short_t and mid_t > long_t, (
        f"Expected inverted-U turnaround: 4-12h={mid_t:.3f}, 1-2.5h={short_t:.3f}, 24-72h={long_t:.3f}"
    )

    # 5. Ineligible dataset validation
    raw_ineligible = load_csv_rows(ineligible_path)
    assert len(raw_ineligible) >= 1500, f"Expected >= 1500 ineligible rows, got {len(raw_ineligible)}"
    assert list(raw_ineligible[0].keys()) == INELIGIBLE_CSV_COLUMNS
    for idx, raw in enumerate(raw_ineligible):
        row = coerce_row(raw, idx, require_target=False)
        assert parse_int(raw["is_operationally_eligible"], "is_operationally_eligible", idx) == 0
        ok, _ = check_eligibility(row)
        assert not ok, f"Ineligible V3B row {idx} unexpectedly passed check_eligibility"

    # 6. End-to-end deterministic reproducibility check
    reproduced_identical = False
    if verify_reproducibility:
        regen_elig, _ = generate_eligible_dataset_v3b(len(raw_eligible), int(metadata["master_seed"]))
        regen_inelig, _ = generate_ineligible_dataset_v3b(len(raw_ineligible), int(metadata["ineligible_seed"]))
        assert len(regen_elig) == len(raw_eligible)
        for i, (orig, rep) in enumerate(zip(raw_eligible, regen_elig)):
            for col in ELIGIBLE_CSV_COLUMNS:
                assert str(orig[col]) == str(rep[col]), (
                    f"Reproducibility mismatch in eligible row {i} col '{col}': {orig[col]} != {rep[col]}"
                )
        for i, (orig, rep) in enumerate(zip(raw_ineligible, regen_inelig)):
            for col in INELIGIBLE_CSV_COLUMNS:
                assert str(orig[col]) == str(rep[col]), (
                    f"Reproducibility mismatch in ineligible row {i} col '{col}': {orig[col]} != {rep[col]}"
                )
        reproduced_identical = True

    return {
        "dataset_version": metadata["dataset_version"],
        "eligible_rows": total_rows,
        "ineligible_rows": len(raw_ineligible),
        "total_groups": len(group_rows_map),
        "mean_group_size": round(mean_group_size, 2),
        "mixed_group_ratio": round(mixed_group_ratio, 4),
        "positive_rate": round(pos_rate, 4),
        "split_counts": split_counts,
        "split_positive_rates": {k: round(split_pos[k] / split_counts[k], 4) for k in split_counts},
        "inspection_ordinary_counts": insp_ordinary_counts,
        "inspection_compound_counts": insp_compound_counts,
        "coverage_counts": coverage,
        "single_feature_max_auc": single_feature_aucs,
        "inverted_u_checks": {
            "utilization": {k: round(statistics.mean(v), 4) for k, v in util_bins.items()},
            "turnaround": {k: round(statistics.mean(v), 4) for k, v in turn_bins.items()},
        },
        "feature_ranges": {
            k: {"min": round(min(v), 6), "max": round(max(v), 6), "nunique": len(set(v))}
            for k, v in numeric_vals.items()
        },
        "leakage_checks": "ZERO_CROSS_SPLIT_GROUP_ID_OR_EXACT_ROW_LEAKAGE",
        "reproducibility_verified": reproduced_identical,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Nexus Opportunity Engine V3B datasets.")
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    parser.add_argument(
        "--skip-repro",
        action="store_true",
        help="Skip full regeneration comparison during validation.",
    )
    args = parser.parse_args()

    try:
        report = validate_v3b(args.data_dir, verify_reproducibility=not args.skip_repro)
    except (AssertionError, ValueError, KeyError, json.JSONDecodeError) as exc:
        print(f"V3B VALIDATION FAILED: {exc}", file=sys.stderr)
        sys.exit(1)

    print("ALL V3B VALIDATIONS PASSED")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
