#!/usr/bin/env python3
"""Nexus Opportunity Engine — Synthetic Dataset Generator V1.

Generates two separated local synthetic datasets for backhaul opportunity research:
1. opportunity_eligible_v1.csv (~8,000 samples passing all operational & domain eligibility constraints)
2. opportunity_ineligible_v1.csv (samples intentionally violating individual/combined eligibility rules)
3. dataset_metadata_v1.json (reproducibility config, feature spec, split stats, and audit notes)

Uses Python standard library only. Does not access production DB or external AI APIs.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

DATASET_VERSION = "1.0.0"
MASTER_SEED = 20261206
TARGET_ELIGIBLE_SAMPLES = 8000
TARGET_INELIGIBLE_SAMPLES = 1200

WIB_TZ = timezone(timedelta(hours=7), name="+07:00")
BASE_SIM_START = datetime(2026, 6, 1, 6, 0, tzinfo=WIB_TZ)

# Actual enum values audited from backend/database/migrations/001_initial_schema.sql
ACTUAL_TRIP_STATUSES = ["draft", "scheduled", "in_transit", "completed", "cancelled"]
# V1 scope focuses strictly on pre-arrival backhaul recommendation before Trip 1 completes
ELIGIBLE_FIRST_TRIP_STATUSES = ["scheduled", "in_transit"]

ACTUAL_SHIPMENT_STATUSES = ["draft", "open", "matched", "in_transit", "completed", "cancelled"]
ELIGIBLE_SHIPMENT_STATUS = "open"

ACTUAL_VEHICLE_STATUSES = ["active", "in_maintenance", "inactive", "retired"]
ELIGIBLE_VEHICLE_STATUS = "active"

ACTUAL_INSPECTION_STATUSES = ["unknown", "fit", "needs_attention", "not_roadworthy"]
ELIGIBLE_INSPECTION_STATUSES = ["fit", "unknown", "needs_attention"]

# Actual categories audited from VehicleFormModal.tsx and shipments.ts
SUGGESTED_VEHICLE_TYPES = [
    "Pickup",
    "CDE",
    "CDD Box",
    "Fuso",
    "Wingbox",
    "Tronton",
    "Reefer",
]

PRESET_CARGO_TYPES = [
    "General Cargo",
    "Food & Beverage",
    "Frozen Goods",
    "Electronics",
    "Construction Materials",
    "Industrial Goods",
    "Others",
]

VEHICLE_SPECS: Dict[str, Dict[str, Any]] = {
    "Pickup": {
        "weight_range": (1000.0, 2000.0),
        "volume_range": (4.0, 8.0),
        "typical_cargo": ["General Cargo", "Electronics", "Food & Beverage", "Others"],
    },
    "CDE": {
        "weight_range": (2200.0, 3200.0),
        "volume_range": (8.0, 13.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Others"],
    },
    "CDD Box": {
        "weight_range": (4000.0, 6000.0),
        "volume_range": (14.0, 22.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Industrial Goods", "Others"],
    },
    "Fuso": {
        "weight_range": (7500.0, 9500.0),
        "volume_range": (24.0, 34.0),
        "typical_cargo": ["General Cargo", "Construction Materials", "Industrial Goods", "Food & Beverage", "Others"],
    },
    "Wingbox": {
        "weight_range": (10000.0, 15000.0),
        "volume_range": (36.0, 52.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Industrial Goods", "Construction Materials"],
    },
    "Tronton": {
        "weight_range": (15000.0, 22000.0),
        "volume_range": (45.0, 62.0),
        "typical_cargo": ["Construction Materials", "Industrial Goods", "General Cargo"],
    },
    "Reefer": {
        "weight_range": (4500.0, 12000.0),
        "volume_range": (16.0, 38.0),
        "typical_cargo": ["Frozen Goods", "Food & Beverage"],
    },
}

# Realistic B2B Indonesian logistics corridors: (city_a, city_b, base_duration_hours, std_hours)
CORRIDORS: List[Tuple[str, str, float, float]] = [
    ("Surabaya", "Jakarta", 15.0, 1.8),
    ("Jakarta", "Bandung", 3.5, 0.7),
    ("Jakarta", "Semarang", 8.5, 1.1),
    ("Surabaya", "Semarang", 5.5, 0.9),
    ("Jakarta", "Lampung", 7.0, 1.1),
    ("Surabaya", "Denpasar", 9.0, 1.3),
    ("Bandung", "Semarang", 7.0, 1.0),
    ("Jakarta", "Palembang", 12.0, 1.6),
    ("Medan", "Pekanbaru", 11.5, 1.5),
    ("Makassar", "Parepare", 3.5, 0.6),
]

# Explicit operational eligibility thresholds for V1
MIN_TURNAROUND_HOURS = 1.0
MIN_PICKUP_LEAD_TIME_HOURS = 0.0
MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 0.5
MIN_DEADLINE_SLACK_HOURS = 0.0

# Model V1 feature contract (strictly excludes IDs, raw timestamps, constant-1 hard constraint flags,
# collinear linear decomposition pickup_lead_time_hours, and latent probability)
ML_FEATURE_COLUMNS = [
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
    "vehicle_inspection_status",
]

METADATA_AND_CONTEXT_COLUMNS = [
    "scenario_group_id",
    "trip_group_id",
    "shipment_group_id",
    "split",
    "prediction_as_of_at",
    "first_trip_origin",
    "first_trip_destination",
    "first_trip_status",
    "first_trip_planned_departure_at",
    "first_trip_planned_arrival_at",
    "estimated_first_trip_arrival_at",
    "vehicle_type",
    "vehicle_status",
    "vehicle_max_weight_kg",
    "vehicle_max_volume_m3",
    "vehicle_allowed_cargo_types",
    "shipment_origin",
    "shipment_destination",
    "shipment_status",
    "shipment_cargo_type",
    "shipment_weight_kg",
    "shipment_volume_m3",
    "shipment_required_vehicle_type",
    "pickup_scheduled_at",
    "estimated_return_departure_at",
    "estimated_return_arrival_at",
    "delivery_deadline_at",
    "vehicle_type_compatibility",
    "cargo_compatibility",
    "pickup_lead_time_hours",
]

TARGET_COLUMN = "opportunity_suitability"

ELIGIBLE_CSV_COLUMNS = METADATA_AND_CONTEXT_COLUMNS + ML_FEATURE_COLUMNS + [TARGET_COLUMN]

INELIGIBLE_CSV_COLUMNS = (
    METADATA_AND_CONTEXT_COLUMNS
    + ML_FEATURE_COLUMNS
    + ["is_operationally_eligible", "eligibility_reason"]
)


def normalize_text(value: Optional[str]) -> str:
    if not value:
        return ""
    return " ".join(value.strip().lower().split())


def round_to_minutes(dt: datetime) -> datetime:
    """Snap datetime to whole minutes so hour arithmetic stays exact in ISO timestamps."""
    discard = timedelta(seconds=dt.second, microseconds=dt.microsecond)
    return dt - discard


def hours_between(later: datetime, earlier: datetime) -> float:
    return round((later - earlier).total_seconds() / 3600.0, 6)


def sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-x)
        return 1.0 / (1.0 + z)
    z = math.exp(x)
    return z / (1.0 + z)


def check_eligibility(row: Dict[str, Any]) -> Tuple[bool, str]:
    """Deterministic operational eligibility checker used both for audit and ineligible dataset."""
    if row["first_trip_status"] not in ELIGIBLE_FIRST_TRIP_STATUSES:
        return False, "FIRST_TRIP_STATUS_NOT_ELIGIBLE"

    if row["shipment_status"] != ELIGIBLE_SHIPMENT_STATUS:
        return False, "SHIPMENT_NOT_OPEN"

    if row["vehicle_status"] != ELIGIBLE_VEHICLE_STATUS:
        return False, "VEHICLE_NOT_ACTIVE"

    if row["vehicle_inspection_status"] == "not_roadworthy":
        return False, "VEHICLE_NOT_ROADWORTHY"

    if (
        normalize_text(row["shipment_origin"]) != normalize_text(row["first_trip_destination"])
        or normalize_text(row["shipment_destination"]) != normalize_text(row["first_trip_origin"])
    ):
        return False, "ROUTE_MISMATCH"

    if row["shipment_weight_kg"] <= 0 or row["shipment_weight_kg"] > row["vehicle_max_weight_kg"]:
        return False, "WEIGHT_OVERLOAD"

    if row["shipment_volume_m3"] <= 0 or row["shipment_volume_m3"] > row["vehicle_max_volume_m3"]:
        return False, "VOLUME_OVERLOAD"

    if row["vehicle_type_compatibility"] != 1:
        return False, "VEHICLE_TYPE_MISMATCH"

    if row["cargo_compatibility"] != 1:
        return False, "CARGO_NOT_ALLOWED"

    if row["pickup_lead_time_hours"] < MIN_PICKUP_LEAD_TIME_HOURS:
        return False, "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL"

    if row["pickup_to_departure_buffer_hours"] < MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS:
        return False, "PICKUP_AFTER_OR_TOO_CLOSE_TO_RETURN_DEPARTURE"

    if row["turnaround_time_hours"] < MIN_TURNAROUND_HOURS:
        return False, "INSUFFICIENT_TURNAROUND_TIME"

    if row["delivery_deadline_slack_hours"] < MIN_DEADLINE_SLACK_HOURS:
        return False, "DEADLINE_EXCEEDED"

    return True, "ELIGIBLE"


def compute_latent_utility_and_sample(
    row: Dict[str, Any],
    rng: random.Random,
) -> int:
    """Compute continuous latent utility score with stochastic noise and sample binary target.

    Note: Internal probability p is intentionally NOT returned or stored in dataset features.
    """
    u_w = float(row["weight_utilization_ratio"])
    u_v = float(row["volume_utilization_ratio"])
    u_avg = 0.5 * (u_w + u_v)
    u_imbalance = abs(u_w - u_v)

    t_turn = float(row["turnaround_time_hours"])
    b_pickup = float(row["pickup_to_departure_buffer_hours"])
    s_dead = float(row["delivery_deadline_slack_hours"])
    d_trip = float(row["estimated_return_duration_hours"])

    insp = row["vehicle_inspection_status"]
    if insp == "fit":
        insp_term = 0.55
    elif insp == "unknown":
        insp_term = -0.15
    else:  # needs_attention
        insp_term = -0.75

    pref_term = 0.25 if row["has_vehicle_preference"] == 1 else 0.0

    # Non-linear utilization preference: sweet spot ~0.55..0.88, penalize very low fill or near-limit squeeze
    util_term = (
        2.65 * u_avg
        - 1.85 * max(0.0, u_avg - 0.88)
        - 1.45 * max(0.0, 0.35 - u_avg)
        - 1.35 * u_imbalance
    )

    # Penalty for TOO SHORT turnaround (1h..3h) where loading/arrival jitter risks missing return slot
    turnaround_term = -2.25 * math.exp(-0.70 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))

    # Penalty for tight pickup buffer before return departure
    pickup_buffer_term = -1.15 * math.exp(
        -0.90 * max(0.0, b_pickup - MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS)
    )

    # Reward comfortable deadline slack with diminishing returns & penalty when near 0h
    deadline_term = 0.45 * math.log1p(max(0.0, s_dead)) - 1.35 * math.exp(
        -0.80 * max(0.0, s_dead)
    )

    # Interaction terms: long corridors with good fill are attractive; unbalanced + tight turnaround hurts
    interaction_term = (
        0.028 * min(d_trip, 18.0)
        + 0.90 * (u_avg * math.log1p(min(s_dead, 12.0)) / 2.5)
        - 0.85 * (u_imbalance * math.exp(-0.50 * max(0.0, t_turn - MIN_TURNAROUND_HOURS)))
    )

    intercept = -1.65
    noise = rng.gauss(0.0, 0.45)

    z = (
        intercept
        + util_term
        + turnaround_term
        + pickup_buffer_term
        + deadline_term
        + interaction_term
        + insp_term
        + pref_term
        + noise
    )

    p = sigmoid(z)
    return 1 if rng.random() < p else 0


def build_base_trip_context(
    rng: random.Random,
    scenario_idx: int,
    *,
    force_vehicle_status: Optional[str] = None,
    force_inspection_status: Optional[str] = None,
    force_trip_status: Optional[str] = None,
) -> Dict[str, Any]:
    corridor = CORRIDORS[scenario_idx % len(CORRIDORS)]
    if rng.random() < 0.5:
        t1_origin, t1_dest, base_dur, dur_std = corridor
    else:
        t1_dest, t1_origin, base_dur, dur_std = corridor

    v_type = rng.choice(SUGGESTED_VEHICLE_TYPES)
    spec = VEHICLE_SPECS[v_type]
    max_weight_kg = round(rng.uniform(*spec["weight_range"]) / 50.0) * 50.0
    max_volume_m3 = round(rng.uniform(*spec["volume_range"]) * 2.0) / 2.0

    # Fleet allowed_cargo_types: 20% empty (= unrestricted), 80% 2..5 categories matching vehicle
    if rng.random() < 0.20:
        allowed_cargos: List[str] = []
    else:
        k_cargo = rng.randint(1, len(spec["typical_cargo"]))
        allowed_cargos = sorted(rng.sample(spec["typical_cargo"], k=k_cargo))

    v_status = force_vehicle_status or ELIGIBLE_VEHICLE_STATUS
    if force_inspection_status is not None:
        insp_status = force_inspection_status
    else:
        insp_status = rng.choices(
            ELIGIBLE_INSPECTION_STATUSES, weights=[0.65, 0.20, 0.15], k=1
        )[0]

    t1_status = force_trip_status or rng.choices(
        ELIGIBLE_FIRST_TRIP_STATUSES, weights=[0.55, 0.45], k=1
    )[0]

    # Minute-aligned timestamps
    day_offset = rng.randint(0, 120)
    hour_offset = rng.randint(4, 22)
    t1_dep = round_to_minutes(
        BASE_SIM_START + timedelta(days=day_offset, hours=hour_offset)
    )
    dur_hours = max(2.0, round((base_dur + rng.gauss(0.0, dur_std)) * 4.0) / 4.0)
    t1_arr = round_to_minutes(t1_dep + timedelta(minutes=int(dur_hours * 60)))

    # Prediction timestamp as-of: strictly pre-arrival (before estimated_first_trip_arrival_at)
    if t1_status == "scheduled":
        as_of_offset_min = -rng.randint(30, 12 * 60)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=as_of_offset_min))
    else:  # in_transit
        max_progress = max(30, int(dur_hours * 60) - 30)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=rng.randint(15, max_progress)))

    return {
        "scenario_group_id": f"SCN-{scenario_idx:05d}",
        "trip_group_id": f"TRP-{scenario_idx:05d}",
        "prediction_as_of_at": as_of.isoformat(),
        "first_trip_origin": t1_origin,
        "first_trip_destination": t1_dest,
        "first_trip_status": t1_status,
        "first_trip_planned_departure_at": t1_dep.isoformat(),
        "first_trip_planned_arrival_at": t1_arr.isoformat(),
        "estimated_first_trip_arrival_at": t1_arr.isoformat(),
        "_t1_dep_dt": t1_dep,
        "_t1_arr_dt": t1_arr,
        "_return_dur_minutes": int(dur_hours * 60),
        "vehicle_type": v_type,
        "vehicle_status": v_status,
        "vehicle_inspection_status": insp_status,
        "vehicle_max_weight_kg": max_weight_kg,
        "vehicle_max_volume_m3": max_volume_m3,
        "allowed_cargos": allowed_cargos,
        "vehicle_allowed_cargo_types": "|".join(allowed_cargos) if allowed_cargos else "ALL_UNRESTRICTED",
    }


def build_candidate_row(
    trip_ctx: Dict[str, Any],
    cand_idx: int,
    *,
    shipment_origin: str,
    shipment_destination: str,
    shipment_status: str,
    cargo_type: str,
    weight_kg: float,
    volume_m3: float,
    required_vehicle_type: Optional[str],
    pickup_dt: datetime,
    ret_dep_dt: datetime,
    deadline_dt: datetime,
) -> Dict[str, Any]:
    ret_arr_dt = round_to_minutes(
        ret_dep_dt + timedelta(minutes=trip_ctx["_return_dur_minutes"])
    )
    est_t1_arr_dt = trip_ctx["_t1_arr_dt"]

    v_type_compat = (
        1
        if not required_vehicle_type
        or normalize_text(required_vehicle_type) == normalize_text(trip_ctx["vehicle_type"])
        else 0
    )
    has_v_pref = 1 if required_vehicle_type else 0

    allowed_cargos = trip_ctx["allowed_cargos"]
    cargo_compat = (
        1
        if len(allowed_cargos) == 0
        or any(normalize_text(c) == normalize_text(cargo_type) for c in allowed_cargos)
        else 0
    )

    row: Dict[str, Any] = {
        "scenario_group_id": trip_ctx["scenario_group_id"],
        "trip_group_id": trip_ctx["trip_group_id"],
        "shipment_group_id": f"{trip_ctx['scenario_group_id']}-SHP-{cand_idx:02d}",
        "split": "",
        "prediction_as_of_at": trip_ctx["prediction_as_of_at"],
        "first_trip_origin": trip_ctx["first_trip_origin"],
        "first_trip_destination": trip_ctx["first_trip_destination"],
        "first_trip_status": trip_ctx["first_trip_status"],
        "first_trip_planned_departure_at": trip_ctx["first_trip_planned_departure_at"],
        "first_trip_planned_arrival_at": trip_ctx["first_trip_planned_arrival_at"],
        "estimated_first_trip_arrival_at": trip_ctx["estimated_first_trip_arrival_at"],
        "vehicle_type": trip_ctx["vehicle_type"],
        "vehicle_status": trip_ctx["vehicle_status"],
        "vehicle_max_weight_kg": trip_ctx["vehicle_max_weight_kg"],
        "vehicle_max_volume_m3": trip_ctx["vehicle_max_volume_m3"],
        "vehicle_allowed_cargo_types": trip_ctx["vehicle_allowed_cargo_types"],
        "shipment_origin": shipment_origin,
        "shipment_destination": shipment_destination,
        "shipment_status": shipment_status,
        "shipment_cargo_type": cargo_type,
        "shipment_weight_kg": round(weight_kg, 2),
        "shipment_volume_m3": round(volume_m3, 3),
        "shipment_required_vehicle_type": required_vehicle_type or "",
        "pickup_scheduled_at": pickup_dt.isoformat(),
        "estimated_return_departure_at": ret_dep_dt.isoformat(),
        "estimated_return_arrival_at": ret_arr_dt.isoformat(),
        "delivery_deadline_at": deadline_dt.isoformat(),
        "vehicle_type_compatibility": v_type_compat,
        "cargo_compatibility": cargo_compat,
        # ML Features
        "weight_utilization_ratio": round(weight_kg / trip_ctx["vehicle_max_weight_kg"], 6),
        "volume_utilization_ratio": round(volume_m3 / trip_ctx["vehicle_max_volume_m3"], 6),
        "pickup_lead_time_hours": hours_between(pickup_dt, est_t1_arr_dt),
        "turnaround_time_hours": hours_between(ret_dep_dt, est_t1_arr_dt),
        "pickup_to_departure_buffer_hours": hours_between(ret_dep_dt, pickup_dt),
        "estimated_return_duration_hours": round(trip_ctx["_return_dur_minutes"] / 60.0, 6),
        "delivery_deadline_slack_hours": hours_between(deadline_dt, ret_arr_dt),
        "has_vehicle_preference": has_v_pref,
        "vehicle_inspection_status": trip_ctx["vehicle_inspection_status"],
    }
    return row


def generate_eligible_dataset(
    target_samples: int,
    seed: int,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    rng = random.Random(seed)
    groups: List[List[Dict[str, Any]]] = []
    total_rows = 0
    scenario_idx = 1

    while total_rows < target_samples:
        remaining_needed = target_samples - total_rows
        if remaining_needed <= 6 and remaining_needed >= 2:
            group_size = remaining_needed
        else:
            group_size = rng.randint(2, 6)
            if total_rows + group_size > target_samples:
                group_size = remaining_needed

        trip_ctx = build_base_trip_context(rng, scenario_idx)
        allowed_cargos = trip_ctx["allowed_cargos"]
        valid_cargos = allowed_cargos if allowed_cargos else PRESET_CARGO_TYPES

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]

        group_rows: List[Dict[str, Any]] = []
        for cand_idx in range(1, group_size + 1):
            # Diverse utilization profiles (light, balanced sweet-spot, heavy, skewed)
            profile = rng.choices(
                ["sweet_spot", "light", "heavy", "skewed"],
                weights=[0.45, 0.20, 0.20, 0.15],
                k=1,
            )[0]

            if profile == "sweet_spot":
                w_ratio = rng.uniform(0.50, 0.88)
                v_ratio = min(0.95, max(0.35, w_ratio + rng.uniform(-0.14, 0.14)))
            elif profile == "light":
                w_ratio = rng.uniform(0.12, 0.45)
                v_ratio = min(0.60, max(0.10, w_ratio + rng.uniform(-0.12, 0.15)))
            elif profile == "heavy":
                w_ratio = rng.uniform(0.80, 0.99)
                v_ratio = min(0.99, max(0.65, w_ratio + rng.uniform(-0.12, 0.10)))
            else:  # skewed
                if rng.random() < 0.5:
                    w_ratio = rng.uniform(0.70, 0.96)
                    v_ratio = rng.uniform(0.12, 0.38)
                else:
                    w_ratio = rng.uniform(0.12, 0.38)
                    v_ratio = rng.uniform(0.70, 0.96)

            weight_kg = max(10.0, min(trip_ctx["vehicle_max_weight_kg"], round(w_ratio * trip_ctx["vehicle_max_weight_kg"], 2)))
            volume_m3 = max(0.2, min(trip_ctx["vehicle_max_volume_m3"], round(v_ratio * trip_ctx["vehicle_max_volume_m3"], 3)))

            # Minute-aligned timeline satisfying:
            # pickup_lead_time >= 0, pickup_buffer >= 0.5h (30m), turnaround >= 1.0h (60m), deadline_slack >= 0
            lead_min = rng.choice([0, 30, 60, 90, 120, 180, 240, 360, 480])
            buf_min = rng.choice([30, 45, 60, 90, 120, 180, 240, 360])
            turn_min = lead_min + buf_min  # Guaranteed >= 60 except 0+30 -> clamp!
            if turn_min < 60:
                buf_min = 60 - lead_min

            slack_min = rng.choice([15, 30, 60, 120, 240, 360, 480, 720, 1080, 1440])

            pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
            ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
            ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
            deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

            req_vehicle_type = trip_ctx["vehicle_type"] if rng.random() < 0.65 else None
            cargo_type = rng.choice(valid_cargos)

            row = build_candidate_row(
                trip_ctx,
                cand_idx,
                shipment_origin=trip_ctx["first_trip_destination"],
                shipment_destination=trip_ctx["first_trip_origin"],
                shipment_status=ELIGIBLE_SHIPMENT_STATUS,
                cargo_type=cargo_type,
                weight_kg=weight_kg,
                volume_m3=volume_m3,
                required_vehicle_type=req_vehicle_type,
                pickup_dt=pickup_dt,
                ret_dep_dt=ret_dep_dt,
                deadline_dt=deadline_dt,
            )

            eligible, reason = check_eligibility(row)
            assert eligible, f"Generated eligible row failed eligibility check: {reason}"

            row[TARGET_COLUMN] = compute_latent_utility_and_sample(row, rng)
            group_rows.append(row)

        groups.append(group_rows)
        total_rows += len(group_rows)
        scenario_idx += 1

    # Stratified group assignment targeting 70% / 15% / 15% without ever splitting a group
    # Order groups deterministically with slight tie-breaking shuffle sorted by group positive rate
    indexed_groups = []
    for idx, g in enumerate(groups):
        pos_rate = sum(r[TARGET_COLUMN] for r in g) / len(g)
        indexed_groups.append((round(pos_rate, 3), rng.random(), idx, g))
    indexed_groups.sort(key=lambda item: (item[0], item[1]))

    # 20-slot stratified block: 14 train (70%), 3 validation (15%), 3 test (15%)
    slot_pattern = (
        ["train"] * 7
        + ["validation"] * 1
        + ["train"] * 3
        + ["test"] * 1
        + ["train"] * 2
        + ["validation"] * 1
        + ["train"] * 1
        + ["test"] * 1
        + ["train"] * 1
        + ["validation"] * 1
        + ["test"] * 1
    )
    assert len(slot_pattern) == 20

    all_rows: List[Dict[str, Any]] = []
    split_stats: Dict[str, Dict[str, Any]] = {
        "train": {"groups": 0, "rows": 0, "positives": 0, "negatives": 0},
        "validation": {"groups": 0, "rows": 0, "positives": 0, "negatives": 0},
        "test": {"groups": 0, "rows": 0, "positives": 0, "negatives": 0},
    }

    for pos_in_sorted, (_, _, _, g) in enumerate(indexed_groups):
        split_name = slot_pattern[pos_in_sorted % 20]
        split_stats[split_name]["groups"] += 1
        for r in g:
            r["split"] = split_name
            split_stats[split_name]["rows"] += 1
            if r[TARGET_COLUMN] == 1:
                split_stats[split_name]["positives"] += 1
            else:
                split_stats[split_name]["negatives"] += 1
            all_rows.append(r)

    # Restore clean scenario order inside CSV while keeping assigned split
    all_rows.sort(key=lambda r: (r["scenario_group_id"], r["shipment_group_id"]))

    return all_rows, {
        "total_groups": len(groups),
        "total_rows": total_rows,
        "splits": split_stats,
    }


def generate_ineligible_dataset(
    target_samples: int,
    seed: int,
) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    rng = random.Random(seed)
    failure_modes = [
        "WEIGHT_OVERLOAD",
        "VOLUME_OVERLOAD",
        "ROUTE_MISMATCH",
        "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL",
        "PICKUP_AFTER_RETURN_DEPARTURE",
        "INSUFFICIENT_TURNAROUND_TIME",
        "DEADLINE_EXCEEDED",
        "VEHICLE_NOT_ACTIVE",
        "VEHICLE_NOT_ROADWORTHY",
        "VEHICLE_TYPE_MISMATCH",
        "CARGO_NOT_ALLOWED",
    ]

    rows: List[Dict[str, Any]] = []
    reason_counts: Dict[str, int] = {}

    for i in range(1, target_samples + 1):
        mode = failure_modes[(i - 1) % len(failure_modes)]
        scn_num = 90000 + i

        force_v_status = None
        force_insp_status = None
        if mode == "VEHICLE_NOT_ACTIVE":
            force_v_status = rng.choice(["in_maintenance", "inactive", "retired"])
        elif mode == "VEHICLE_NOT_ROADWORTHY":
            force_insp_status = "not_roadworthy"

        trip_ctx = build_base_trip_context(
            rng,
            scn_num,
            force_vehicle_status=force_v_status,
            force_inspection_status=force_insp_status,
        )

        # Start from valid baseline values, then apply specific single violation
        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]

        shipment_origin = trip_ctx["first_trip_destination"]
        shipment_destination = trip_ctx["first_trip_origin"]
        weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(0.30, 0.80), 2)
        volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(0.30, 0.80), 3)

        # Ensure non-empty allowed_cargos when testing CARGO_NOT_ALLOWED
        if mode == "CARGO_NOT_ALLOWED":
            if not trip_ctx["allowed_cargos"]:
                trip_ctx["allowed_cargos"] = ["General Cargo", "Electronics"]
                trip_ctx["vehicle_allowed_cargo_types"] = "Electronics|General Cargo"
            forbidden = [c for c in PRESET_CARGO_TYPES if c not in trip_ctx["allowed_cargos"]]
            cargo_type = rng.choice(forbidden) if forbidden else "Frozen Goods"
            if cargo_type in trip_ctx["allowed_cargos"]:
                trip_ctx["allowed_cargos"] = ["General Cargo"]
                trip_ctx["vehicle_allowed_cargo_types"] = "General Cargo"
                cargo_type = "Frozen Goods"
        else:
            valid_cargos = trip_ctx["allowed_cargos"] or PRESET_CARGO_TYPES
            cargo_type = rng.choice(valid_cargos)

        req_vehicle_type = trip_ctx["vehicle_type"] if rng.random() < 0.5 else None

        lead_min = 90
        buf_min = 90
        slack_min = 180

        if mode == "WEIGHT_OVERLOAD":
            weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(1.05, 1.45), 2)
        elif mode == "VOLUME_OVERLOAD":
            volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(1.05, 1.50), 3)
        elif mode == "ROUTE_MISMATCH":
            # Same direction instead of backhaul, or unrelated destination
            if rng.random() < 0.5:
                shipment_origin = trip_ctx["first_trip_origin"]
                shipment_destination = trip_ctx["first_trip_destination"]
            else:
                other_cities = [
                    c for (a, b, _, _) in CORRIDORS for c in (a, b)
                    if normalize_text(c) not in {
                        normalize_text(trip_ctx["first_trip_origin"]),
                        normalize_text(trip_ctx["first_trip_destination"]),
                    }
                ]
                shipment_destination = rng.choice(other_cities)
        elif mode == "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL":
            lead_min = -rng.choice([30, 60, 120, 240])
            buf_min = abs(lead_min) + 120
        elif mode == "PICKUP_AFTER_RETURN_DEPARTURE":
            lead_min = 180
            buf_min = -rng.choice([30, 60, 120])  # pickup scheduled after return departure
        elif mode == "INSUFFICIENT_TURNAROUND_TIME":
            lead_min = 10
            buf_min = 35  # 45 mins < 60 mins minimum turnaround
            # Wait: let's test both <30m buffer or 0m lead + 45m buffer
            if rng.random() < 0.5:
                lead_min = 15
                buf_min = 30  # turnaround 45m < 60m, while buffer = 30m (0.5h)
        elif mode == "DEADLINE_EXCEEDED":
            slack_min = -rng.choice([30, 60, 180, 360])
        elif mode == "VEHICLE_TYPE_MISMATCH":
            other_types = [v for v in SUGGESTED_VEHICLE_TYPES if v != trip_ctx["vehicle_type"]]
            req_vehicle_type = rng.choice(other_types)

        pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
        ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
        ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
        deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

        row = build_candidate_row(
            trip_ctx,
            1,
            shipment_origin=shipment_origin,
            shipment_destination=shipment_destination,
            shipment_status=ELIGIBLE_SHIPMENT_STATUS,
            cargo_type=cargo_type,
            weight_kg=weight_kg,
            volume_m3=volume_m3,
            required_vehicle_type=req_vehicle_type,
            pickup_dt=pickup_dt,
            ret_dep_dt=ret_dep_dt,
            deadline_dt=deadline_dt,
        )
        row["split"] = "ineligible_test"

        is_elig, detected_reason = check_eligibility(row)
        assert not is_elig, f"Expected ineligible row for mode={mode}, got eligible"

        row["is_operationally_eligible"] = 0
        row["eligibility_reason"] = detected_reason
        reason_counts[detected_reason] = reason_counts.get(detected_reason, 0) + 1
        rows.append(row)

    return rows, reason_counts


def write_csv(path: Path, columns: List[str], rows: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Nexus Opportunity Engine synthetic datasets (V1).")
    parser.add_argument("--seed", type=int, default=MASTER_SEED)
    parser.add_argument("--eligible-count", type=int, default=TARGET_ELIGIBLE_SAMPLES)
    parser.add_argument("--ineligible-count", type=int, default=TARGET_INELIGIBLE_SAMPLES)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    args = parser.parse_args()

    eligible_rows, eligible_stats = generate_eligible_dataset(
        target_samples=args.eligible_count,
        seed=args.seed,
    )
    ineligible_rows, ineligible_reason_counts = generate_ineligible_dataset(
        target_samples=args.ineligible_count,
        seed=args.seed + 1,
    )

    eligible_csv_path = args.output_dir / "opportunity_eligible_v1.csv"
    ineligible_csv_path = args.output_dir / "opportunity_ineligible_v1.csv"
    metadata_path = args.output_dir / "dataset_metadata_v1.json"

    write_csv(eligible_csv_path, ELIGIBLE_CSV_COLUMNS, eligible_rows)
    write_csv(ineligible_csv_path, INELIGIBLE_CSV_COLUMNS, ineligible_rows)

    total_pos = sum(1 for r in eligible_rows if r[TARGET_COLUMN] == 1)
    total_neg = len(eligible_rows) - total_pos

    metadata = {
        "dataset_version": DATASET_VERSION,
        "master_seed": args.seed,
        "ineligible_seed": args.seed + 1,
        "simulation_disclaimer": (
            "Synthetic dataset generated locally for V1 pipeline & ranking experiments. "
            "Target 'opportunity_suitability' is a simulated latent-utility label, not real booking probability."
        ),
        "return_duration_proxy_note": (
            "estimated_return_duration_hours uses Trip 1 planned duration (planned_arrival_at - planned_departure_at) "
            "as a V1 simulation proxy on the reverse corridor, not live traffic routing."
        ),
        "point_in_time_policy": (
            "V1 enforces a strict pre-arrival prediction regime: first_trip_status is restricted to "
            "['scheduled', 'in_transit'], prediction_as_of_at is strictly earlier than estimated_first_trip_arrival_at "
            "(first_trip_planned_arrival_at), and no post-arrival actual timestamps are mixed into V1."
        ),
        "capacity_rule_note": (
            "Before Trip 2 is created, vehicle capacity available for backhaul is sourced from vehicles.max_weight_kg "
            "and vehicles.max_volume_m3 (assuming Trip 1 cargo is unloaded before return). Residual capacity after loading "
            "the candidate shipment is intentionally excluded from V1 ML features."
        ),
        "actual_app_enums": {
            "trips_status": ACTUAL_TRIP_STATUSES,
            "eligible_first_trip_status": ELIGIBLE_FIRST_TRIP_STATUSES,
            "shipment_requests_status": ACTUAL_SHIPMENT_STATUSES,
            "eligible_shipment_status": ELIGIBLE_SHIPMENT_STATUS,
            "vehicles_status": ACTUAL_VEHICLE_STATUSES,
            "eligible_vehicle_status": ELIGIBLE_VEHICLE_STATUS,
            "vehicles_inspection_status": ACTUAL_INSPECTION_STATUSES,
            "eligible_inspection_status": ELIGIBLE_INSPECTION_STATUSES,
            "suggested_vehicle_types": SUGGESTED_VEHICLE_TYPES,
            "preset_cargo_types": PRESET_CARGO_TYPES,
        },
        "eligibility_thresholds": {
            "min_turnaround_time_hours": MIN_TURNAROUND_HOURS,
            "min_pickup_lead_time_hours": MIN_PICKUP_LEAD_TIME_HOURS,
            "min_pickup_to_departure_buffer_hours": MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS,
            "min_delivery_deadline_slack_hours": MIN_DEADLINE_SLACK_HOURS,
            "max_weight_utilization_ratio": 1.0,
            "max_volume_utilization_ratio": 1.0,
            "vehicle_type_compatibility_hard_constraint": True,
            "cargo_compatibility_hard_constraint": True,
        },
        "ml_feature_columns": ML_FEATURE_COLUMNS,
        "excluded_from_ml_features": {
            "identifiers_and_metadata": [
                "scenario_group_id",
                "trip_group_id",
                "shipment_group_id",
                "split",
                "prediction_as_of_at",
            ],
            "raw_timestamps": [
                "first_trip_planned_departure_at",
                "first_trip_planned_arrival_at",
                "estimated_first_trip_arrival_at",
                "pickup_scheduled_at",
                "estimated_return_departure_at",
                "estimated_return_arrival_at",
                "delivery_deadline_at",
            ],
            "constant_1_hard_constraints_in_eligible": [
                "vehicle_type_compatibility",
                "cargo_compatibility",
            ],
            "collinear_time_components_kept_for_audit": [
                "pickup_lead_time_hours",
            ],
            "forbidden_post_booking_or_unavailable_fields": [
                "provider_id",
                "requester_id",
                "user_id",
                "booking_status",
                "agreed_price_idr",
                "provider_historical_completion_rate",
                "actual_departure_at",
                "actual_arrival_at",
                "internal_latent_probability",
            ],
        },
        "target_column": TARGET_COLUMN,
        "eligible_summary": {
            "total_rows": len(eligible_rows),
            "total_groups": eligible_stats["total_groups"],
            "positives": total_pos,
            "negatives": total_neg,
            "positive_rate": round(total_pos / len(eligible_rows), 4),
            "splits": {
                split_name: {
                    **vals,
                    "row_share": round(vals["rows"] / len(eligible_rows), 4),
                    "positive_rate": round(vals["positives"] / vals["rows"], 4) if vals["rows"] else 0.0,
                }
                for split_name, vals in eligible_stats["splits"].items()
            },
        },
        "ineligible_summary": {
            "total_rows": len(ineligible_rows),
            "reason_counts": ineligible_reason_counts,
        },
    }

    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    with metadata_path.open("w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    print(
        f"Generated {len(eligible_rows)} eligible rows ({eligible_stats['total_groups']} groups, "
        f"pos={total_pos} [{total_pos/len(eligible_rows):.2%}], neg={total_neg}) "
        f"and {len(ineligible_rows)} ineligible rows in {args.output_dir}"
    )


if __name__ == "__main__":
    main()
