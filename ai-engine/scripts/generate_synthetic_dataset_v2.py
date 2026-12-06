#!/usr/bin/env python3
"""Nexus Opportunity Engine — Synthetic Dataset Generator V2.

Addresses V1 coverage gaps while preserving full V1 compatibility (8-feature contract & app enums):
1. Broad utilization ratios (0.01 to 1.00), including ultra-low LTL and near-full segments.
2. Segregated regular vs special_heavy vehicle profiles (up to 95,000 kg / 110 m3).
3. Diverse corridor durations: short (1.5-5.5h), provincial (5.5-16h), long-haul (16-28h),
   and cross-island multi-day (28-60h).
4. Continuous time features: turnaround (1-36h), pickup buffer (0.5-12h), deadline slack (0-72h).
5. Improved latent utility: inverted-U utilization, inverted-U turnaround (short + idle penalties),
   and relative deadline slack vs trip duration.

Target 'opportunity_suitability' remains a synthetic simulation label (NOT real booking probability
and NOT financial profitability/margin).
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

DATASET_VERSION = "2.0.0"
MASTER_SEED = 20261206
TARGET_ELIGIBLE_SAMPLES = 14000
TARGET_INELIGIBLE_SAMPLES = 1500

WIB_TZ = timezone(timedelta(hours=7), name="+07:00")
BASE_SIM_START = datetime(2026, 6, 1, 6, 0, tzinfo=WIB_TZ)

ACTUAL_TRIP_STATUSES = ["draft", "scheduled", "in_transit", "completed", "cancelled"]
ELIGIBLE_FIRST_TRIP_STATUSES = ["scheduled", "in_transit"]

ACTUAL_SHIPMENT_STATUSES = ["draft", "open", "matched", "in_transit", "completed", "cancelled"]
ELIGIBLE_SHIPMENT_STATUS = "open"

ACTUAL_VEHICLE_STATUSES = ["active", "in_maintenance", "inactive", "retired"]
ELIGIBLE_VEHICLE_STATUS = "active"

ACTUAL_INSPECTION_STATUSES = ["unknown", "fit", "needs_attention", "not_roadworthy"]
ELIGIBLE_INSPECTION_STATUSES = ["fit", "unknown", "needs_attention"]

REGULAR_VEHICLE_TYPES = [
    "Pickup",
    "CDE",
    "CDD Box",
    "Fuso",
    "Wingbox",
    "Tronton",
    "Reefer",
]
SPECIAL_VEHICLE_TYPES = [
    "Trailer 40ft",
    "Special Heavy Carrier",
]
ALL_VEHICLE_TYPES = REGULAR_VEHICLE_TYPES + SPECIAL_VEHICLE_TYPES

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
        "tier": "regular",
        "weight_range": (1000.0, 2000.0),
        "volume_range": (4.0, 8.0),
        "typical_cargo": ["General Cargo", "Electronics", "Food & Beverage", "Others"],
    },
    "CDE": {
        "tier": "regular",
        "weight_range": (2200.0, 3200.0),
        "volume_range": (8.0, 13.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Others"],
    },
    "CDD Box": {
        "tier": "regular",
        "weight_range": (4000.0, 6000.0),
        "volume_range": (14.0, 22.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Industrial Goods", "Others"],
    },
    "Fuso": {
        "tier": "regular",
        "weight_range": (7500.0, 9500.0),
        "volume_range": (24.0, 34.0),
        "typical_cargo": ["General Cargo", "Construction Materials", "Industrial Goods", "Food & Beverage", "Others"],
    },
    "Wingbox": {
        "tier": "regular",
        "weight_range": (10000.0, 16000.0),
        "volume_range": (36.0, 54.0),
        "typical_cargo": ["General Cargo", "Food & Beverage", "Electronics", "Industrial Goods", "Construction Materials"],
    },
    "Tronton": {
        "tier": "regular",
        "weight_range": (16000.0, 24000.0),
        "volume_range": (48.0, 65.0),
        "typical_cargo": ["Construction Materials", "Industrial Goods", "General Cargo"],
    },
    "Reefer": {
        "tier": "regular",
        "weight_range": (4500.0, 12000.0),
        "volume_range": (16.0, 38.0),
        "typical_cargo": ["Frozen Goods", "Food & Beverage"],
    },
    "Trailer 40ft": {
        "tier": "special_heavy",
        "weight_range": (25000.0, 45000.0),
        "volume_range": (60.0, 78.0),
        "typical_cargo": ["Industrial Goods", "Construction Materials", "General Cargo", "Electronics"],
    },
    "Special Heavy Carrier": {
        "tier": "special_heavy",
        "weight_range": (50000.0, 95000.0),
        "volume_range": (80.0, 110.0),
        "typical_cargo": ["Industrial Goods", "Construction Materials", "General Cargo", "Others"],
    },
}

# Expanded corridors covering short, provincial, long-haul (including ~24h), and cross-island (up to ~60h)
# Tuple: (city_a, city_b, corridor_tier, min_dur_h, max_dur_h)
CORRIDORS: List[Tuple[str, str, str, float, float]] = [
    ("Jakarta", "Bandung", "short", 1.5, 5.5),
    ("Makassar", "Parepare", "short", 2.0, 5.0),
    ("Surabaya", "Semarang", "provincial", 4.5, 9.0),
    ("Jakarta", "Lampung", "provincial", 5.5, 11.0),
    ("Jakarta", "Semarang", "provincial", 6.5, 13.0),
    ("Surabaya", "Denpasar", "provincial", 7.0, 14.0),
    ("Surabaya", "Jakarta", "provincial", 11.0, 18.0),
    ("Jakarta", "Palembang", "long_haul", 12.0, 22.0),
    ("Medan", "Pekanbaru", "long_haul", 11.0, 20.0),
    ("Jakarta", "Medan", "long_haul", 20.0, 34.0),
    ("Surabaya", "Medan", "cross_island", 28.0, 48.0),
    ("Surabaya", "Balikpapan", "cross_island", 24.0, 44.0),
    ("Jakarta", "Makassar", "cross_island", 32.0, 60.0),
    ("Jakarta", "Pontianak", "cross_island", 26.0, 52.0),
]

MIN_TURNAROUND_HOURS = 1.0
MIN_PICKUP_LEAD_TIME_HOURS = 0.0
MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 0.5
MIN_DEADLINE_SLACK_HOURS = 0.0
MAX_TURNAROUND_HOURS = 36.0
MAX_PICKUP_BUFFER_HOURS = 12.0
MAX_DEADLINE_SLACK_HOURS = 72.0

# Strict 8-feature ML contract identical to V1 and Express backend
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
    "fleet_tier",
    "corridor_tier",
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


def compute_latent_utility_and_sample_v2(
    row: Dict[str, Any],
    rng: random.Random,
) -> int:
    """V2 continuous latent utility with inverted-U utilization, inverted-U turnaround,
    relative deadline slack, non-linear interactions, and Gaussian noise.

    Target 'opportunity_suitability' is purely simulated suitability (NOT profitability/margin
    and NOT real-world booking probability).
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
        insp_term = 0.50
    elif insp == "unknown":
        insp_term = -0.15
    else:  # needs_attention
        insp_term = -0.80

    pref_term = 0.18 if row["has_vehicle_preference"] == 1 else 0.0

    # 1. Inverted-U Utilization:
    #    - Optimal zone around u_avg = 0.65..0.82
    #    - Progressive penalty for ultra-low fill (<0.25 and especially <0.10)
    #    - Sharp risk/handling squeeze penalty near full boundary (>0.88)
    #    - Imbalance penalty when weight and volume differ sharply
    util_term = (
        1.25
        - 4.80 * ((u_avg - 0.72) ** 2)
        - 1.45 * math.exp(-12.0 * u_avg)
        - 6.50 * max(0.0, u_avg - 0.86)
        - 1.25 * u_imbalance
    )

    # 2. Inverted-U Turnaround (1h .. 36h):
    #    - Strong penalty for too-short turnaround (1..3h)
    #    - Sweet spot ~4..12h
    #    - Idle waiting penalty beyond 14h (gradual up to 36h)
    turnaround_term = (
        -2.20 * math.exp(-0.75 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
        - 0.085 * max(0.0, t_turn - 14.0)
    )

    # 3. Pickup-to-departure buffer (0.5h .. 12h):
    #    - Tight loading window penalty (<1.5h)
    #    - Mild staging delay penalty (>6h)
    pickup_buffer_term = (
        -1.05 * math.exp(-0.90 * max(0.0, b_pickup - MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS))
        - 0.055 * max(0.0, b_pickup - 6.0)
    )

    # 4. Deadline Slack (absolute + relative to trip duration):
    rel_slack = s_dead / max(d_trip, 2.0)
    deadline_term = (
        0.28 * math.log1p(max(0.0, s_dead))
        - 1.25 * math.exp(-0.80 * max(0.0, s_dead))
        + 0.72 * math.log1p(min(rel_slack, 3.0))
        - 1.35 * math.exp(-2.60 * rel_slack)
    )

    # 5. Duration & Non-linear interactions:
    #    - Moderate-to-long trips benefit more when well-filled & comfortably buffered;
    #      very tight long-haul + tight turnaround suffers compound risk.
    well_filled_factor = max(0.0, 1.0 - 2.2 * abs(u_avg - 0.68))
    interaction_term = (
        0.55 * well_filled_factor * min(rel_slack, 1.5)
        - 0.75 * (u_imbalance * math.exp(-0.50 * max(0.0, t_turn - MIN_TURNAROUND_HOURS)))
        - 0.012 * max(0.0, d_trip - 24.0) * max(0.0, 0.5 - rel_slack)
    )

    # Calibrated intercept targeting overall positive rate ~48-52% (inside 45-55%)
    intercept = -1.15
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


def build_base_trip_context_v2(
    rng: random.Random,
    scenario_idx: int,
    *,
    force_vehicle_status: Optional[str] = None,
    force_inspection_status: Optional[str] = None,
    force_vehicle_type: Optional[str] = None,
) -> Dict[str, Any]:
    # Segregate regular fleet (~88%) vs special_heavy (~12%) consistently at scenario level
    if force_vehicle_type:
        v_type = force_vehicle_type
    elif rng.random() < 0.12:
        v_type = rng.choice(SPECIAL_VEHICLE_TYPES)
    else:
        v_type = rng.choice(REGULAR_VEHICLE_TYPES)

    spec = VEHICLE_SPECS[v_type]
    fleet_tier = spec["tier"]
    max_weight_kg = round(rng.uniform(*spec["weight_range"]) / 100.0) * 100.0
    max_volume_m3 = round(rng.uniform(*spec["volume_range"]) * 2.0) / 2.0

    # Special heavy vehicles operate predominantly on provincial/long-haul/cross-island corridors
    if fleet_tier == "special_heavy":
        eligible_corridors = [c for c in CORRIDORS if c[2] in ("provincial", "long_haul", "cross_island")]
    elif v_type in ("Pickup", "CDE"):
        eligible_corridors = [c for c in CORRIDORS if c[2] in ("short", "provincial")]
    else:
        eligible_corridors = CORRIDORS

    corridor = rng.choice(eligible_corridors)
    if rng.random() < 0.5:
        t1_origin, t1_dest, corridor_tier, min_dur, max_dur = corridor
    else:
        t1_dest, t1_origin, corridor_tier, min_dur, max_dur = corridor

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
            ELIGIBLE_INSPECTION_STATUSES, weights=[0.64, 0.21, 0.15], k=1
        )[0]

    t1_status = rng.choices(
        ELIGIBLE_FIRST_TRIP_STATUSES, weights=[0.55, 0.45], k=1
    )[0]

    day_offset = rng.randint(0, 150)
    hour_offset = rng.randint(0, 23)
    minute_offset = rng.choice([0, 15, 30, 45])
    t1_dep = round_to_minutes(
        BASE_SIM_START + timedelta(days=day_offset, hours=hour_offset, minutes=minute_offset)
    )

    # Continuous minute-snapped duration within corridor range
    dur_hours = rng.uniform(min_dur, max_dur)
    dur_minutes = max(90, int(round(dur_hours * 60)))
    t1_arr = round_to_minutes(t1_dep + timedelta(minutes=dur_minutes))

    # Strict pre-arrival prediction timestamp
    if t1_status == "scheduled":
        as_of_offset_min = -rng.randint(30, 16 * 60)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=as_of_offset_min))
    else:  # in_transit
        max_progress = max(30, dur_minutes - 30)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=rng.randint(15, max_progress)))

    return {
        "scenario_group_id": f"SCN2-{scenario_idx:05d}",
        "trip_group_id": f"TRP2-{scenario_idx:05d}",
        "prediction_as_of_at": as_of.isoformat(),
        "fleet_tier": fleet_tier,
        "corridor_tier": corridor_tier,
        "first_trip_origin": t1_origin,
        "first_trip_destination": t1_dest,
        "first_trip_status": t1_status,
        "first_trip_planned_departure_at": t1_dep.isoformat(),
        "first_trip_planned_arrival_at": t1_arr.isoformat(),
        "estimated_first_trip_arrival_at": t1_arr.isoformat(),
        "_t1_dep_dt": t1_dep,
        "_t1_arr_dt": t1_arr,
        "_return_dur_minutes": dur_minutes,
        "vehicle_type": v_type,
        "vehicle_status": v_status,
        "vehicle_inspection_status": insp_status,
        "vehicle_max_weight_kg": max_weight_kg,
        "vehicle_max_volume_m3": max_volume_m3,
        "allowed_cargos": allowed_cargos,
        "vehicle_allowed_cargo_types": "|".join(allowed_cargos) if allowed_cargos else "ALL_UNRESTRICTED",
    }


def build_candidate_row_v2(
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

    return {
        "scenario_group_id": trip_ctx["scenario_group_id"],
        "trip_group_id": trip_ctx["trip_group_id"],
        "shipment_group_id": f"{trip_ctx['scenario_group_id']}-SHP-{cand_idx:02d}",
        "split": "",
        "prediction_as_of_at": trip_ctx["prediction_as_of_at"],
        "fleet_tier": trip_ctx["fleet_tier"],
        "corridor_tier": trip_ctx["corridor_tier"],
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
        "pickup_lead_time_hours": hours_between(pickup_dt, est_t1_arr_dt),
        # 8 ML Features
        "weight_utilization_ratio": round(weight_kg / trip_ctx["vehicle_max_weight_kg"], 6),
        "volume_utilization_ratio": round(volume_m3 / trip_ctx["vehicle_max_volume_m3"], 6),
        "turnaround_time_hours": hours_between(ret_dep_dt, est_t1_arr_dt),
        "pickup_to_departure_buffer_hours": hours_between(ret_dep_dt, pickup_dt),
        "estimated_return_duration_hours": round(trip_ctx["_return_dur_minutes"] / 60.0, 6),
        "delivery_deadline_slack_hours": hours_between(deadline_dt, ret_arr_dt),
        "has_vehicle_preference": has_v_pref,
        "vehicle_inspection_status": trip_ctx["vehicle_inspection_status"],
    }


def sample_utilization_pair(rng: random.Random, fleet_tier: str) -> Tuple[float, float]:
    """Sample realistic weight & volume ratios across [0.01, 1.00] using regime mixture."""
    if fleet_tier == "special_heavy":
        profile = rng.choices(
            ["ultra_low", "low", "efficient", "near_full", "skewed"],
            weights=[0.30, 0.22, 0.25, 0.10, 0.13],
            k=1,
        )[0]
    else:
        profile = rng.choices(
            ["ultra_low", "low", "efficient", "near_full", "skewed"],
            weights=[0.14, 0.18, 0.35, 0.18, 0.15],
            k=1,
        )[0]

    if profile == "ultra_low":
        w_ratio = rng.uniform(0.01, 0.12)
        v_ratio = min(0.25, max(0.01, w_ratio * rng.uniform(0.6, 2.2) + rng.uniform(0.0, 0.06)))
    elif profile == "low":
        w_ratio = rng.uniform(0.12, 0.42)
        v_ratio = min(0.58, max(0.08, w_ratio + rng.uniform(-0.14, 0.16)))
    elif profile == "efficient":
        w_ratio = rng.uniform(0.45, 0.85)
        v_ratio = min(0.92, max(0.35, w_ratio + rng.uniform(-0.15, 0.15)))
    elif profile == "near_full":
        w_ratio = rng.uniform(0.85, 1.00)
        v_ratio = min(1.00, max(0.68, w_ratio + rng.uniform(-0.14, 0.10)))
    else:  # skewed
        if rng.random() < 0.5:
            w_ratio = rng.uniform(0.65, 0.98)
            v_ratio = rng.uniform(0.06, 0.35)
        else:
            w_ratio = rng.uniform(0.04, 0.35)
            v_ratio = rng.uniform(0.65, 0.98)

    return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))


def sample_continuous_timeline(
    rng: random.Random,
    corridor_tier: str,
) -> Tuple[int, int, int]:
    """Return continuous minute-aligned (lead_min, buf_min, slack_min).

    Covers:
    - pickup_to_departure_buffer: 0.5h..12.0h (with realistic spike at 2.0h)
    - turnaround_time: 1.0h..36.0h
    - delivery_deadline_slack: 0.0h..72.0h scaled coherently with corridor tier
    """
    # Pickup buffer (30..720 mins)
    r_buf = rng.random()
    if r_buf < 0.22:
        buf_min = 120  # Default backend handling buffer 2.0h
    elif r_buf < 0.55:
        buf_min = rng.randint(30, 180)
    elif r_buf < 0.85:
        buf_min = rng.randint(181, 420)
    else:
        buf_min = rng.randint(421, 720)

    # Total turnaround target: 60..2160 mins (1..36h), with turnaround = lead + buf
    r_turn = rng.random()
    if r_turn < 0.16:
        turn_min = rng.randint(max(60, buf_min), max(60, buf_min) + 120)
    elif r_turn < 0.65:
        turn_min = rng.randint(max(180, buf_min), max(180, min(720, buf_min + 600)))
    else:
        turn_min = rng.randint(max(720, buf_min), 2160)

    turn_min = max(60, min(2160, turn_min))
    if buf_min > turn_min:
        buf_min = max(30, turn_min)
        if turn_min < 60:
            turn_min = 60
    lead_min = turn_min - buf_min

    # Continuous deadline slack (0..4320 mins = 0..72h), correlated with corridor tier
    r_slack = rng.random()
    if corridor_tier == "short":
        slack_hours = rng.uniform(0.0, 12.0) if r_slack < 0.75 else rng.uniform(12.0, 36.0)
    elif corridor_tier == "provincial":
        if r_slack < 0.25:
            slack_hours = rng.uniform(0.0, 3.0)
        elif r_slack < 0.75:
            slack_hours = rng.uniform(3.0, 24.0)
        else:
            slack_hours = rng.uniform(24.0, 48.0)
    else:  # long_haul or cross_island
        if r_slack < 0.20:
            slack_hours = rng.uniform(0.0, 5.0)
        elif r_slack < 0.65:
            slack_hours = rng.uniform(5.0, 36.0)
        else:
            slack_hours = rng.uniform(36.0, 72.0)

    slack_min = max(0, min(4320, int(round(slack_hours * 60))))
    return lead_min, buf_min, slack_min


def generate_eligible_dataset_v2(
    target_samples: int,
    seed: int,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    rng = random.Random(seed)
    groups: List[List[Dict[str, Any]]] = []
    total_rows = 0
    scenario_idx = 1

    while total_rows < target_samples:
        remaining_needed = target_samples - total_rows
        if 2 <= remaining_needed <= 6:
            group_size = remaining_needed
        else:
            group_size = rng.randint(2, 6)
            if total_rows + group_size > target_samples:
                group_size = remaining_needed

        trip_ctx = build_base_trip_context_v2(rng, scenario_idx)
        allowed_cargos = trip_ctx["allowed_cargos"]
        valid_cargos = allowed_cargos if allowed_cargos else PRESET_CARGO_TYPES

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]

        group_rows: List[Dict[str, Any]] = []
        for cand_idx in range(1, group_size + 1):
            w_ratio, v_ratio = sample_utilization_pair(rng, trip_ctx["fleet_tier"])

            # Guarantee exact positive weight/volume within [0.01, 1.00]
            weight_kg = min(
                trip_ctx["vehicle_max_weight_kg"],
                max(
                    round(0.01 * trip_ctx["vehicle_max_weight_kg"], 2),
                    round(w_ratio * trip_ctx["vehicle_max_weight_kg"], 2),
                ),
            )
            volume_m3 = min(
                trip_ctx["vehicle_max_volume_m3"],
                max(
                    round(0.01 * trip_ctx["vehicle_max_volume_m3"], 3),
                    round(v_ratio * trip_ctx["vehicle_max_volume_m3"], 3),
                ),
            )

            lead_min, buf_min, slack_min = sample_continuous_timeline(
                rng, trip_ctx["corridor_tier"]
            )

            pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
            ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
            ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
            deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

            req_vehicle_type = trip_ctx["vehicle_type"] if rng.random() < 0.60 else None
            cargo_type = rng.choice(valid_cargos)

            row = build_candidate_row_v2(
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
            assert eligible, f"Generated V2 eligible row failed check_eligibility: {reason}"

            row[TARGET_COLUMN] = compute_latent_utility_and_sample_v2(row, rng)
            group_rows.append(row)

        groups.append(group_rows)
        total_rows += len(group_rows)
        scenario_idx += 1

    # Stratified group split 70 / 15 / 15 keeping scenario_group_id atomic
    indexed_groups = []
    for idx, g in enumerate(groups):
        pos_rate = sum(r[TARGET_COLUMN] for r in g) / len(g)
        indexed_groups.append((round(pos_rate, 3), rng.random(), idx, g))
    indexed_groups.sort(key=lambda item: (item[0], item[1]))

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

    all_rows.sort(key=lambda r: (r["scenario_group_id"], r["shipment_group_id"]))

    return all_rows, {
        "total_groups": len(groups),
        "total_rows": total_rows,
        "splits": split_stats,
    }


def generate_ineligible_dataset_v2(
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

        trip_ctx = build_base_trip_context_v2(
            rng,
            scn_num,
            force_vehicle_status=force_v_status,
            force_inspection_status=force_insp_status,
        )

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]
        shipment_origin = trip_ctx["first_trip_destination"]
        shipment_destination = trip_ctx["first_trip_origin"]
        weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(0.20, 0.80), 2)
        volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(0.20, 0.80), 3)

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
        lead_min, buf_min, slack_min = 120, 120, 300

        if mode == "WEIGHT_OVERLOAD":
            weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(1.05, 1.45), 2)
        elif mode == "VOLUME_OVERLOAD":
            volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(1.05, 1.45), 3)
        elif mode == "ROUTE_MISMATCH":
            if rng.random() < 0.5:
                shipment_origin = trip_ctx["first_trip_origin"]
                shipment_destination = trip_ctx["first_trip_destination"]
            else:
                other_cities = [
                    c for (a, b, _, _, _) in CORRIDORS for c in (a, b)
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
            buf_min = -rng.choice([30, 60, 120])
        elif mode == "INSUFFICIENT_TURNAROUND_TIME":
            lead_min = 15
            buf_min = 30
        elif mode == "DEADLINE_EXCEEDED":
            slack_min = -rng.choice([30, 60, 180, 360])
        elif mode == "VEHICLE_TYPE_MISMATCH":
            other_types = [v for v in ALL_VEHICLE_TYPES if v != trip_ctx["vehicle_type"]]
            req_vehicle_type = rng.choice(other_types)

        pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
        ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
        ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
        deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

        row = build_candidate_row_v2(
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
        assert not is_elig, f"Expected ineligible row for mode={mode}"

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
    parser = argparse.ArgumentParser(description="Generate Nexus Opportunity Engine synthetic datasets (V2).")
    parser.add_argument("--seed", type=int, default=MASTER_SEED)
    parser.add_argument("--eligible-count", type=int, default=TARGET_ELIGIBLE_SAMPLES)
    parser.add_argument("--ineligible-count", type=int, default=TARGET_INELIGIBLE_SAMPLES)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "generated",
    )
    args = parser.parse_args()

    eligible_rows, eligible_stats = generate_eligible_dataset_v2(
        target_samples=args.eligible_count,
        seed=args.seed,
    )
    ineligible_rows, ineligible_reason_counts = generate_ineligible_dataset_v2(
        target_samples=args.ineligible_count,
        seed=args.seed + 1,
    )

    eligible_csv_path = args.output_dir / "opportunity_eligible_v2.csv"
    ineligible_csv_path = args.output_dir / "opportunity_ineligible_v2.csv"
    metadata_path = args.output_dir / "dataset_metadata_v2.json"

    write_csv(eligible_csv_path, ELIGIBLE_CSV_COLUMNS, eligible_rows)
    write_csv(ineligible_csv_path, INELIGIBLE_CSV_COLUMNS, ineligible_rows)

    total_pos = sum(1 for r in eligible_rows if r[TARGET_COLUMN] == 1)
    total_neg = len(eligible_rows) - total_pos

    metadata = {
        "dataset_version": DATASET_VERSION,
        "master_seed": args.seed,
        "ineligible_seed": args.seed + 1,
        "simulation_disclaimer": (
            "Synthetic dataset V2 generated locally for expanded coverage & backhaul ranking experiments. "
            "Target 'opportunity_suitability' is a simulated latent-utility label (NOT real booking probability "
            "and NOT profitability/financial margin). Proportions across regimes reflect scenario coverage, not real-world frequencies."
        ),
        "point_in_time_policy": (
            "V2 maintains strict pre-arrival regime: first_trip_status in ['scheduled', 'in_transit'], "
            "prediction_as_of_at < estimated_first_trip_arrival_at (first_trip_planned_arrival_at)."
        ),
        "return_duration_proxy_note": (
            "estimated_return_duration_hours uses Trip 1 planned duration as a V2 pre-arrival proxy across "
            "short, provincial, long_haul, and cross_island corridors (1.5h to 60h)."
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
            "regular_vehicle_types": REGULAR_VEHICLE_TYPES,
            "special_vehicle_types": SPECIAL_VEHICLE_TYPES,
            "preset_cargo_types": PRESET_CARGO_TYPES,
        },
        "eligibility_thresholds": {
            "min_turnaround_time_hours": MIN_TURNAROUND_HOURS,
            "min_pickup_lead_time_hours": MIN_PICKUP_LEAD_TIME_HOURS,
            "min_pickup_to_departure_buffer_hours": MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS,
            "min_delivery_deadline_slack_hours": MIN_DEADLINE_SLACK_HOURS,
            "max_weight_utilization_ratio": 1.0,
            "max_volume_utilization_ratio": 1.0,
        },
        "ml_feature_columns": ML_FEATURE_COLUMNS,
        "excluded_from_ml_features": {
            "identifiers_and_metadata": [
                "scenario_group_id",
                "trip_group_id",
                "shipment_group_id",
                "split",
                "prediction_as_of_at",
                "fleet_tier",
                "corridor_tier",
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
        f"Generated V2: {len(eligible_rows)} eligible rows ({eligible_stats['total_groups']} groups, "
        f"pos={total_pos} [{total_pos/len(eligible_rows):.2%}], neg={total_neg}) "
        f"and {len(ineligible_rows)} ineligible rows in {args.output_dir}"
    )


if __name__ == "__main__":
    main()
