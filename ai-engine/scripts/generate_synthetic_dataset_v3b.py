#!/usr/bin/env python3
"""Nexus Opportunity Engine — Synthetic Dataset Generator V3B (Phase 1).

Builds an isolated V3B synthetic dataset preserving the exact 8-feature external
Express/FastAPI contract while expanding operational coverage and risk interactions:
1. Turnaround duration expanded from [1.0, 36.0]h to [1.0, 72.0]h with dense
   sampling in both short rush (1.0-2.5h) and long/extreme idle (24.0-72.0h) zones.
2. Enriched tight deadline slack: explicit 0.0-0.5h, relative slack < 0.08 and < 0.15,
   co-occurring across both short (<= 6h) and long (>= 12h / >= 20h) corridors.
3. Expanded utilization extremes: ultra-low (< 0.12), near-full (0.94-1.00),
   severe weight-volume imbalance (|w - v| >= 0.50), plus ordinary baseline fill.
4. All eligible inspection categories ('fit', 'unknown', 'needs_attention') in both
   ordinary and compound-risk regimes.
5. Explicit multi-risk compound scenarios:
   - tight_deadline + long_turnaround
   - tight_deadline + short_turnaround
   - near_full_utilization + needs_attention
   - high_utilization + long_trip
   - weight_volume_imbalance + tight_deadline
   - low_utilization + long_turnaround
6. Independently versioned V3B latent utility function defining
   'opportunity_suitability' as 'simulated_operational_suitability'
   (NOT real booking probability, NOT customer acceptance probability,
    NOT actual company profit, and NOT real-world operational success probability).
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

DATASET_VERSION = "3.1.0"
GENERATOR_VERSION = "generate_synthetic_dataset_v3b.py@3.1.0"
MASTER_SEED = 20261211
# Chosen size: 18,000 eligible rows (~4,000 groups) ensures sufficient samples
# in every 15% Validation (~2,700) and Test (~2,700) split even across narrow
# compound-risk slices (e.g. near_full + needs_attention, slack<=0.5h + rush/long).
TARGET_ELIGIBLE_SAMPLES = 18000
TARGET_INELIGIBLE_SAMPLES = 1800

WIB_TZ = timezone(timedelta(hours=7), name="+07:00")
BASE_SIM_START = datetime(2026, 7, 1, 6, 0, tzinfo=WIB_TZ)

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

CORRIDORS: List[Tuple[str, str, str, float, float]] = [
    ("Jakarta", "Bandung", "short", 1.5, 5.5),
    ("Semarang", "Yogyakarta", "short", 2.5, 5.0),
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

CORRIDOR_REGIMES = ["urban_peak", "normal_day", "overnight_transfer", "industrial_shift"]

SCENARIO_PROFILES = [
    "ordinary",
    "rush_turnaround",
    "long_idle_turnaround",
    "tight_deadline",
    "near_full_squeeze",
    "severe_imbalance",
    "ultra_low_fill",
    "compound_tight_deadline_long_turnaround",
    "compound_tight_deadline_short_turnaround",
    "compound_near_full_needs_attention",
    "compound_high_util_long_trip",
    "compound_imbalance_tight_deadline",
    "compound_low_util_long_turnaround",
]

MIN_TURNAROUND_HOURS = 1.0
MAX_TURNAROUND_HOURS = 72.0
MIN_PICKUP_LEAD_TIME_HOURS = 0.0
MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 0.5
MIN_DEADLINE_SLACK_HOURS = 0.0

# Exact 8 raw input features preserving Express & FastAPI contract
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

ADDITIONAL_V3B_CONTEXT_COLUMNS = {
    "scenario_profile": "Non-feature audit tag identifying the ordinary, boundary, or compound-risk sampling profile used to generate the synthetic candidate."
}

METADATA_AND_CONTEXT_COLUMNS = [
    "scenario_group_id",
    "trip_group_id",
    "shipment_group_id",
    "split",
    "prediction_as_of_at",
    "fleet_tier",
    "corridor_tier",
    "scenario_regime",
    "scenario_profile",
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
TARGET_SEMANTICS = "simulated_operational_suitability"

ELIGIBLE_CSV_COLUMNS = METADATA_AND_CONTEXT_COLUMNS + ML_FEATURE_COLUMNS + [TARGET_COLUMN]
INELIGIBLE_CSV_COLUMNS = (
    METADATA_AND_CONTEXT_COLUMNS
    + ML_FEATURE_COLUMNS
    + ["is_operationally_eligible", "eligibility_reason"]
)

# Documented V3B latent utility coefficients (auditable, local synthetic formula)
LABEL_PARAMETERS_V3B: Dict[str, Any] = {
    "target_column": TARGET_COLUMN,
    "target_semantics": TARGET_SEMANTICS,
    "intercept": 0.65,
    "gaussian_noise_std": 0.55,
    "inspection_terms": {"fit": 0.65, "unknown": -0.15, "needs_attention": -1.45},
    "vehicle_preference_bonus": 0.20,
    "utilization_terms": {
        "optimal_center": 0.68,
        "quadratic_spread_coef": -5.20,
        "ultra_low_exp_coef": -1.85,
        "ultra_low_decay_rate": 11.0,
        "high_util_threshold": 0.86,
        "high_util_slope": -5.80,
        "near_full_max_threshold": 0.94,
        "near_full_max_slope": -28.00,
        "imbalance_linear_slope": -1.50,
        "severe_imbalance_threshold": 0.45,
        "severe_imbalance_extra_slope": -1.75,
    },
    "turnaround_terms": {
        "short_rush_exp_coef": -2.35,
        "short_rush_decay_rate": 0.90,
        "idle_start_hours": 12.0,
        "idle_12_to_24_slope": -0.075,
        "idle_above_24_extra_slope": -0.060,
    },
    "pickup_buffer_terms": {
        "tight_buffer_exp_coef": -0.95,
        "tight_buffer_decay_rate": 1.10,
        "staging_above_6h_slope": -0.040,
    },
    "deadline_terms": {
        "rel_slack_saturation_cap": 0.80,
        "rel_slack_linear_bonus": 0.45,
        "abs_slack_log_cap": 1.50,
        "abs_slack_log_bonus": 0.12,
        "tight_rel_exp_coef": -2.35,
        "tight_rel_decay_rate": 6.50,
        "tight_abs_exp_coef": -1.35,
        "tight_abs_decay_rate": 2.20,
        "long_trip_tight_rel_penalty": -0.50,
    },
    "interaction_terms": {
        "sweet_util_healthy_turn_bonus": 0.80,
        "tight_slack_rush_long_trip_penalty": -1.20,
        "heavy_load_tight_buffer_penalty": -0.80,
        "imbalance_rush_turnaround_penalty": -0.90,
        "severe_imbalance_tight_slack_penalty": -0.60,
        "needs_attention_long_trip_20h_penalty": -0.60,
        "needs_attention_high_util_85_penalty": -0.55,
        "needs_attention_near_full_94_penalty": -0.45,
        "needs_attention_tight_slack_penalty": -0.55,
    },
}


def normalize_text(value: Optional[str]) -> str:
    if not value:
        return ""
    return " ".join(value.strip().lower().split())


def round_to_minutes(dt: datetime) -> datetime:
    return dt - timedelta(seconds=dt.second, microseconds=dt.microsecond)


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


def compute_latent_utility_components_v3b(row: Dict[str, Any]) -> Dict[str, float]:
    """Independently versioned V3B synthetic suitability utility decomposition.

    Represents simulated_operational_suitability (synthetic operational fit),
    NOT real booking probability, customer acceptance, or financial margin.
    """
    u_w = float(row["weight_utilization_ratio"])
    u_v = float(row["volume_utilization_ratio"])
    u_avg = 0.5 * (u_w + u_v)
    u_imb = abs(u_w - u_v)
    u_max = max(u_w, u_v)

    t_turn = float(row["turnaround_time_hours"])
    b_pickup = float(row["pickup_to_departure_buffer_hours"])
    s_dead = float(row["delivery_deadline_slack_hours"])
    d_trip = float(row["estimated_return_duration_hours"])
    rel_slack = s_dead / max(d_trip, 1.0)

    insp = row["vehicle_inspection_status"]
    insp_term = LABEL_PARAMETERS_V3B["inspection_terms"].get(insp, -1.45)
    pref_term = LABEL_PARAMETERS_V3B["vehicle_preference_bonus"] if row["has_vehicle_preference"] == 1 else 0.0

    # 1. Utilization: inverted-U around 0.68 + ultra-low penalty + stronger near-full (>=0.94) squeeze + imbalance penalty
    util_term = (
        1.75
        - 5.20 * ((u_avg - 0.68) ** 2)
        - 1.85 * math.exp(-11.0 * u_avg)
        - 5.80 * max(0.0, u_avg - 0.86)
        - 28.00 * max(0.0, u_max - 0.94)
        - 1.50 * u_imb
        - 1.75 * max(0.0, u_imb - 0.45)
    )

    # 2. Turnaround: sharp rush penalty near 1h, healthy mid-window 4-11.5h, progressively stronger idle decay >24h up to 72h
    turnaround_term = (
        -2.35 * math.exp(-0.90 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
        - 0.075 * max(0.0, t_turn - 12.0)
        - 0.060 * max(0.0, t_turn - 24.0)
    )

    # 3. Pickup buffer: tight loading penalty near 0.5h + mild long staging decay >6h
    pickup_buffer_term = (
        -0.95 * math.exp(-1.10 * max(0.0, b_pickup - MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS))
        - 0.040 * max(0.0, b_pickup - 6.0)
    )

    # 4. Deadline slack: sharp cliff near 0-0.5h & rel_slack < 0.15, stronger on long return trips, clean saturation >= 0.80
    deadline_term = (
        0.45 * min(rel_slack, 0.80)
        + 0.12 * min(math.log1p(max(0.0, s_dead)), 1.50)
        - 2.35 * math.exp(-6.50 * rel_slack)
        - 1.35 * math.exp(-2.20 * max(0.0, s_dead))
        - 0.50 * (max(0.0, 0.15 - rel_slack) / 0.15) * math.log1p(d_trip / 6.0)
    )

    # 5. Operational interaction terms
    sweet_util = max(0.0, 1.0 - 2.4 * abs(u_avg - 0.68))
    if 3.5 <= t_turn <= 11.5:
        healthy_turn = 1.0
    else:
        dist_turn = (3.5 - t_turn) if t_turn < 3.5 else (t_turn - 11.5)
        healthy_turn = max(0.0, 1.0 - 0.12 * dist_turn)

    tight_slack_severity = max(0.0, 0.25 - rel_slack) * 4.0  # in [0, 1] when rel_slack in [0, 0.25]
    rush_factor = 1.0 + math.exp(-0.70 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
    long_trip_factor = 1.0 + 0.025 * max(0.0, d_trip - 6.0)

    needs_attn_compound = 0.0
    if insp == "needs_attention":
        if d_trip >= 20.0:
            needs_attn_compound -= 0.60
        if u_max >= 0.85:
            needs_attn_compound -= 0.55
        if u_max >= 0.94:
            needs_attn_compound -= 0.45
        if rel_slack < 0.25:
            needs_attn_compound -= 0.55 * tight_slack_severity

    interaction_term = (
        0.80 * sweet_util * healthy_turn
        - 1.20 * tight_slack_severity * rush_factor * long_trip_factor
        - 0.80 * max(0.0, u_max - 0.72) * math.exp(-1.10 * max(0.0, b_pickup - 0.5))
        - 0.90 * u_imb * math.exp(-0.50 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
        - 0.60 * max(0.0, u_imb - 0.45) * tight_slack_severity
        + needs_attn_compound
    )

    intercept = LABEL_PARAMETERS_V3B["intercept"]
    deterministic_logit = (
        intercept
        + util_term
        + turnaround_term
        + pickup_buffer_term
        + deadline_term
        + interaction_term
        + insp_term
        + pref_term
    )
    return {
        "intercept": intercept,
        "util_term": util_term,
        "turnaround_term": turnaround_term,
        "pickup_buffer_term": pickup_buffer_term,
        "deadline_term": deadline_term,
        "interaction_term": interaction_term,
        "insp_term": insp_term,
        "pref_term": pref_term,
        "deterministic_logit": deterministic_logit,
    }


def compute_latent_utility_and_sample_v3b(row: Dict[str, Any], rng: random.Random) -> int:
    comps = compute_latent_utility_components_v3b(row)
    noise = rng.gauss(0.0, LABEL_PARAMETERS_V3B["gaussian_noise_std"])
    p = sigmoid(comps["deterministic_logit"] + noise)
    return 1 if rng.random() < p else 0


def build_base_trip_context_v3b(
    rng: random.Random,
    scenario_idx: int,
    *,
    force_vehicle_status: Optional[str] = None,
    force_inspection_status: Optional[str] = None,
    force_corridor_min_hours: Optional[float] = None,
    force_corridor_max_hours: Optional[float] = None,
) -> Dict[str, Any]:
    if rng.random() < 0.14:
        v_type = rng.choice(SPECIAL_VEHICLE_TYPES)
    else:
        v_type = rng.choice(REGULAR_VEHICLE_TYPES)

    spec = VEHICLE_SPECS[v_type]
    fleet_tier = spec["tier"]
    max_weight_kg = round(rng.uniform(*spec["weight_range"]) / 100.0) * 100.0
    max_volume_m3 = round(rng.uniform(*spec["volume_range"]) * 2.0) / 2.0

    if fleet_tier == "special_heavy":
        eligible_corridors = [c for c in CORRIDORS if c[2] in ("provincial", "long_haul", "cross_island")]
    elif v_type in ("Pickup", "CDE"):
        eligible_corridors = [c for c in CORRIDORS if c[2] in ("short", "provincial")]
    else:
        eligible_corridors = list(CORRIDORS)

    if force_corridor_min_hours is not None:
        filtered = [c for c in eligible_corridors if c[4] >= force_corridor_min_hours]
        if not filtered:
            v_type = rng.choice(["CDD Box", "Fuso", "Wingbox", "Tronton"])
            spec = VEHICLE_SPECS[v_type]
            fleet_tier = spec["tier"]
            max_weight_kg = round(rng.uniform(*spec["weight_range"]) / 100.0) * 100.0
            max_volume_m3 = round(rng.uniform(*spec["volume_range"]) * 2.0) / 2.0
            filtered = [c for c in CORRIDORS if c[4] >= force_corridor_min_hours]
        eligible_corridors = filtered
    elif force_corridor_max_hours is not None:
        filtered = [c for c in eligible_corridors if c[3] <= force_corridor_max_hours]
        if filtered:
            eligible_corridors = filtered

    corridor = rng.choice(eligible_corridors)
    if rng.random() < 0.5:
        t1_origin, t1_dest, corridor_tier, min_dur, max_dur = corridor
    else:
        t1_dest, t1_origin, corridor_tier, min_dur, max_dur = corridor

    if force_corridor_min_hours is not None:
        min_dur = max(min_dur, force_corridor_min_hours)
    if force_corridor_max_hours is not None:
        max_dur = min(max_dur, force_corridor_max_hours)
        if min_dur > max_dur:
            min_dur = max_dur * 0.8

    if rng.random() < 0.25:
        allowed_cargos: List[str] = []
    else:
        k_cargo = rng.randint(1, len(spec["typical_cargo"]))
        allowed_cargos = sorted(rng.sample(spec["typical_cargo"], k=k_cargo))

    v_status = force_vehicle_status or ELIGIBLE_VEHICLE_STATUS
    if force_inspection_status is not None:
        insp_status = force_inspection_status
    else:
        insp_status = rng.choices(
            ELIGIBLE_INSPECTION_STATUSES, weights=[0.55, 0.25, 0.20], k=1
        )[0]

    t1_status = rng.choices(
        ELIGIBLE_FIRST_TRIP_STATUSES, weights=[0.55, 0.45], k=1
    )[0]

    regime = rng.choice(CORRIDOR_REGIMES)

    day_offset = rng.randint(0, 150)
    hour_offset = rng.randint(0, 23)
    minute_offset = rng.choice([0, 15, 30, 45])
    t1_dep = round_to_minutes(
        BASE_SIM_START + timedelta(days=day_offset, hours=hour_offset, minutes=minute_offset)
    )

    dur_hours = rng.uniform(min_dur, max_dur)
    dur_minutes = max(90, int(round(dur_hours * 60)))
    t1_arr = round_to_minutes(t1_dep + timedelta(minutes=dur_minutes))

    if t1_status == "scheduled":
        as_of_offset_min = -rng.randint(30, 16 * 60)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=as_of_offset_min))
    else:
        max_progress = max(30, dur_minutes - 30)
        as_of = round_to_minutes(t1_dep + timedelta(minutes=rng.randint(15, max_progress)))

    group_base_slack_regime = rng.choices(["very_tight", "tight", "medium", "comfortable"], weights=[0.08, 0.17, 0.45, 0.30], k=1)[0]
    group_base_turn_min = rng.randint(180, 900) if regime != "urban_peak" else rng.randint(90, 480)

    return {
        "scenario_group_id": f"SCN3B-{scenario_idx:05d}",
        "trip_group_id": f"TRP3B-{scenario_idx:05d}",
        "prediction_as_of_at": as_of.isoformat(),
        "fleet_tier": fleet_tier,
        "corridor_tier": corridor_tier,
        "scenario_regime": regime,
        "_group_slack_regime": group_base_slack_regime,
        "_group_turn_min": group_base_turn_min,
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


def choose_group_scenario_profile(rng: random.Random) -> str:
    return rng.choices(
        SCENARIO_PROFILES,
        weights=[
            0.50,  # ordinary (diverse baseline)
            0.05,  # rush_turnaround (1.0-2.5h)
            0.06,  # long_idle_turnaround (24-72h)
            0.06,  # tight_deadline (0-0.5h or rel<0.08/0.15)
            0.04,  # near_full_squeeze (0.94-1.00)
            0.04,  # severe_imbalance (|w-v| >= 0.50)
            0.05,  # ultra_low_fill (<0.12)
            0.035,  # compound_tight_deadline_long_turnaround
            0.035,  # compound_tight_deadline_short_turnaround
            0.035,  # compound_near_full_needs_attention
            0.035,  # compound_high_util_long_trip
            0.03,  # compound_imbalance_tight_deadline
            0.03,  # compound_low_util_long_turnaround
        ],
        k=1,
    )[0]


def sample_utilization_v3b(
    rng: random.Random,
    fleet_tier: str,
    profile: str,
    anchor_util: Optional[Tuple[float, float]] = None,
) -> Tuple[float, float]:
    if anchor_util is not None:
        w_ratio = anchor_util[0] + rng.uniform(-0.07, 0.07)
        v_ratio = anchor_util[1] + rng.uniform(-0.07, 0.07)
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    if profile in ("near_full_squeeze", "compound_near_full_needs_attention"):
        w_ratio = rng.uniform(0.94, 1.00)
        v_ratio = rng.uniform(0.90, 1.00)
        if max(w_ratio, v_ratio) < 0.94:
            w_ratio = rng.uniform(0.94, 1.00)
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    if profile == "compound_high_util_long_trip":
        w_ratio = rng.uniform(0.84, 1.00)
        v_ratio = rng.uniform(0.75, 1.00)
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    if profile in ("severe_imbalance", "compound_imbalance_tight_deadline"):
        if rng.random() < 0.5:
            w_ratio = rng.uniform(0.74, 0.99)
            v_ratio = rng.uniform(0.02, min(0.22, w_ratio - 0.52))
        else:
            v_ratio = rng.uniform(0.74, 0.99)
            w_ratio = rng.uniform(0.02, min(0.22, v_ratio - 0.52))
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    if profile in ("ultra_low_fill", "compound_low_util_long_turnaround"):
        w_ratio = rng.uniform(0.01, 0.115)
        v_ratio = rng.uniform(0.01, 0.118) if rng.random() < 0.70 else rng.uniform(0.02, 0.22)
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    # Ordinary / timeline-driven profiles sample realistic mix including natural extremes
    if fleet_tier == "special_heavy":
        weights = [0.20, 0.22, 0.36, 0.12, 0.10]
    else:
        weights = [0.12, 0.22, 0.44, 0.12, 0.10]

    tier_prof = rng.choices(["ultra_low", "low", "efficient", "near_full", "skewed"], weights=weights, k=1)[0]
    if tier_prof == "ultra_low":
        w_ratio = rng.uniform(0.01, 0.115)
        v_ratio = min(0.24, max(0.01, w_ratio * rng.uniform(0.6, 2.1) + rng.uniform(0.0, 0.04)))
    elif tier_prof == "low":
        w_ratio = rng.uniform(0.12, 0.44)
        v_ratio = min(0.58, max(0.08, w_ratio + rng.uniform(-0.14, 0.16)))
    elif tier_prof == "efficient":
        w_ratio = rng.uniform(0.45, 0.84)
        v_ratio = min(0.90, max(0.35, w_ratio + rng.uniform(-0.14, 0.14)))
    elif tier_prof == "near_full":
        w_ratio = rng.uniform(0.90, 1.00)
        v_ratio = min(1.00, max(0.75, w_ratio + rng.uniform(-0.12, 0.08)))
    else:
        if rng.random() < 0.5:
            w_ratio = rng.uniform(0.70, 0.98)
            v_ratio = rng.uniform(0.04, 0.26)
        else:
            w_ratio = rng.uniform(0.04, 0.26)
            v_ratio = rng.uniform(0.70, 0.98)

    return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))


def sample_timeline_v3b(
    rng: random.Random,
    trip_ctx: Dict[str, Any],
    profile: str,
    anchor_timeline: Optional[Tuple[int, int, int]] = None,
) -> Tuple[int, int, int]:
    dur_hours = max(1.0, trip_ctx["_return_dur_minutes"] / 60.0)

    if anchor_timeline is not None:
        base_lead, base_buf, base_slack = anchor_timeline
        buf_min = 120 if base_buf == 120 and rng.random() < 0.85 else max(30, min(720, base_buf + rng.randint(-35, 35)))
        turn_min = max(60, min(4320, base_lead + base_buf + rng.randint(-90, 90)))
        if buf_min > turn_min:
            buf_min = max(30, min(buf_min, turn_min))
            turn_min = max(60, turn_min)
        lead_min = max(0, turn_min - buf_min)
        slack_jitter = rng.randint(-20, 20) if base_slack <= 90 else rng.randint(-90, 90)
        slack_min = max(0, min(4320, base_slack + slack_jitter))
        return lead_min, buf_min, slack_min

    # 1. Pickup buffer aligned with Express 2.0h default (~58% at 2.0h)
    r_buf = rng.random()
    if profile in ("rush_turnaround", "compound_tight_deadline_short_turnaround"):
        buf_min = 120 if rng.random() < 0.35 else rng.randint(30, 120)
    else:
        if r_buf < 0.58:
            buf_min = 120
        elif r_buf < 0.74:
            buf_min = rng.randint(30, 119)
        elif r_buf < 0.90:
            buf_min = rng.randint(121, 360)
        else:
            buf_min = rng.randint(361, 720)

    # 2. Turnaround duration [1.0h .. 72.0h] with dense rush (1-2.5h) & long idle (24-72h)
    if profile in ("rush_turnaround", "compound_tight_deadline_short_turnaround"):
        turn_min = rng.randint(60, 150)
    elif profile in (
        "long_idle_turnaround",
        "compound_tight_deadline_long_turnaround",
        "compound_low_util_long_turnaround",
    ):
        # Include exact 72.0h boundary occasionally plus broad 24h..72h spectrum
        if rng.random() < 0.04:
            turn_min = 4320
        else:
            turn_min = rng.randint(1440, 4320)
    else:
        r_turn = rng.random()
        if r_turn < 0.14:
            turn_min = rng.randint(60, 150)
        elif r_turn < 0.72:
            base = trip_ctx["_group_turn_min"] if trip_ctx["scenario_regime"] != "overnight_transfer" else max(240, trip_ctx["_group_turn_min"])
            turn_min = max(90, min(1440, base + rng.randint(-150, 210)))
        elif r_turn < 0.85:
            turn_min = rng.randint(840, 1439)
        else:
            turn_min = rng.randint(1440, 4320)

    if buf_min > turn_min:
        buf_min = max(30, min(buf_min, turn_min))
        if turn_min < 60:
            turn_min = 60
    lead_min = max(0, turn_min - buf_min)

    # 3. Deadline slack: cover 0-0.5h, rel < 0.08, rel < 0.15, medium & comfortable
    if profile in (
        "tight_deadline",
        "compound_tight_deadline_long_turnaround",
        "compound_tight_deadline_short_turnaround",
        "compound_imbalance_tight_deadline",
    ):
        r_tight = rng.random()
        if r_tight < 0.45:
            slack_min = rng.randint(0, 30)  # 0.0 - 0.5 hours
        elif r_tight < 0.78:
            rel_s = rng.uniform(0.005, 0.079)
            slack_min = max(0, min(4320, int(round(rel_s * dur_hours * 60))))
        else:
            rel_s = rng.uniform(0.08, 0.149)
            slack_min = max(0, min(4320, int(round(rel_s * dur_hours * 60))))
    else:
        slack_reg = trip_ctx["_group_slack_regime"] if rng.random() < 0.70 else rng.choices(["very_tight", "tight", "medium", "comfortable"], weights=[0.12, 0.18, 0.44, 0.26], k=1)[0]
        if slack_reg == "very_tight":
            slack_min = rng.randint(0, 30) if rng.random() < 0.55 else max(0, int(round(rng.uniform(0.01, 0.079) * dur_hours * 60)))
        elif slack_reg == "tight":
            rel_s = rng.uniform(0.05, 0.245)
            slack_min = max(0, min(4320, int(round(rel_s * dur_hours * 60))))
        elif slack_reg == "medium":
            rel_s = rng.uniform(0.25, 1.35)
            slack_min = max(0, min(4320, int(round(rel_s * dur_hours * 60))))
        else:
            rel_s = rng.uniform(1.35, 3.20)
            slack_min = max(0, min(4320, int(round(rel_s * dur_hours * 60))))

    return lead_min, buf_min, slack_min


def build_candidate_row_v3b(
    trip_ctx: Dict[str, Any],
    cand_idx: int,
    *,
    scenario_profile: str,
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
        "scenario_regime": trip_ctx["scenario_regime"],
        "scenario_profile": scenario_profile,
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
        # Exact 8 raw ML features
        "weight_utilization_ratio": round(weight_kg / trip_ctx["vehicle_max_weight_kg"], 6),
        "volume_utilization_ratio": round(volume_m3 / trip_ctx["vehicle_max_volume_m3"], 6),
        "turnaround_time_hours": hours_between(ret_dep_dt, est_t1_arr_dt),
        "pickup_to_departure_buffer_hours": hours_between(ret_dep_dt, pickup_dt),
        "estimated_return_duration_hours": round(trip_ctx["_return_dur_minutes"] / 60.0, 6),
        "delivery_deadline_slack_hours": hours_between(deadline_dt, ret_arr_dt),
        "has_vehicle_preference": has_v_pref,
        "vehicle_inspection_status": trip_ctx["vehicle_inspection_status"],
    }


def _feature_signature(row: Dict[str, Any]) -> Tuple[Any, ...]:
    return tuple(row[col] for col in ML_FEATURE_COLUMNS)


def generate_eligible_dataset_v3b(
    target_samples: int,
    seed: int,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    rng = random.Random(seed)
    groups: List[List[Dict[str, Any]]] = []
    seen_feature_sigs: Set[Tuple[Any, ...]] = set()
    total_rows = 0
    scenario_idx = 1

    while total_rows < target_samples:
        remaining_needed = target_samples - total_rows
        if 2 <= remaining_needed <= 6:
            group_size = remaining_needed
        else:
            group_size = rng.randint(4, 5)
            if total_rows + group_size > target_samples:
                group_size = remaining_needed

        group_profile = choose_group_scenario_profile(rng)

        force_insp: Optional[str] = None
        force_min_dur: Optional[float] = None
        force_max_dur: Optional[float] = None
        if group_profile == "compound_near_full_needs_attention":
            force_insp = "needs_attention"
        elif group_profile == "compound_high_util_long_trip":
            force_min_dur = 20.0
        elif group_profile == "tight_deadline" and rng.random() < 0.50:
            # Ensure tight deadlines co-occur visibly with short trips too
            force_max_dur = 6.0 if rng.random() < 0.5 else None
            if force_max_dur is None:
                force_min_dur = 12.0

        trip_ctx = build_base_trip_context_v3b(
            rng,
            scenario_idx,
            force_inspection_status=force_insp,
            force_corridor_min_hours=force_min_dur,
            force_corridor_max_hours=force_max_dur,
        )
        allowed_cargos = trip_ctx["allowed_cargos"]
        valid_cargos = allowed_cargos if allowed_cargos else PRESET_CARGO_TYPES

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]

        anchor_util: Optional[Tuple[float, float]] = None
        anchor_timeline: Optional[Tuple[int, int, int]] = None

        group_rows: List[Dict[str, Any]] = []
        for cand_idx in range(1, group_size + 1):
            # Mix anchor-similar competitor + diverse candidates inside each scenario group
            cand_profile = group_profile if cand_idx <= 2 or rng.random() < 0.55 else choose_group_scenario_profile(rng)
            use_anchor = cand_idx == 2 and anchor_util is not None and rng.random() < 0.65

            row: Optional[Dict[str, Any]] = None
            for attempt in range(8):
                w_ratio, v_ratio = sample_utilization_v3b(
                    rng, trip_ctx["fleet_tier"], cand_profile, anchor_util=anchor_util if (use_anchor and attempt == 0) else None
                )
                lead_min, buf_min, slack_min = sample_timeline_v3b(
                    rng, trip_ctx, cand_profile, anchor_timeline=anchor_timeline if (use_anchor and attempt == 0) else None
                )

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

                pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
                ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
                ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
                deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

                req_vehicle_type = trip_ctx["vehicle_type"] if rng.random() < 0.60 else None
                cargo_type = rng.choice(valid_cargos)

                cand_row = build_candidate_row_v3b(
                    trip_ctx,
                    cand_idx,
                    scenario_profile=cand_profile,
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

                sig = _feature_signature(cand_row)
                if sig not in seen_feature_sigs or attempt == 7:
                    seen_feature_sigs.add(sig)
                    row = cand_row
                    if cand_idx == 1:
                        anchor_util = (w_ratio, v_ratio)
                        anchor_timeline = (lead_min, buf_min, slack_min)
                    break

            assert row is not None
            eligible, reason = check_eligibility(row)
            assert eligible, f"Generated V3B eligible row failed check_eligibility: {reason}"

            row[TARGET_COLUMN] = compute_latent_utility_and_sample_v3b(row, rng)
            group_rows.append(row)

        groups.append(group_rows)
        total_rows += len(group_rows)
        scenario_idx += 1

    # Deterministic group-stratified 70 / 15 / 15 split keeping scenario_group_id atomic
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


def generate_ineligible_dataset_v3b(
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
        scn_num = 95000 + i

        force_v_status = None
        force_insp_status = None
        if mode == "VEHICLE_NOT_ACTIVE":
            force_v_status = rng.choice(["in_maintenance", "inactive", "retired"])
        elif mode == "VEHICLE_NOT_ROADWORTHY":
            force_insp_status = "not_roadworthy"

        trip_ctx = build_base_trip_context_v3b(
            rng,
            scn_num,
            force_vehicle_status=force_v_status,
            force_inspection_status=force_insp_status,
        )

        allowed_cargos = trip_ctx["allowed_cargos"]
        valid_cargos = allowed_cargos if allowed_cargos else PRESET_CARGO_TYPES

        ship_origin = trip_ctx["first_trip_destination"]
        ship_dest = trip_ctx["first_trip_origin"]
        cargo_type = rng.choice(valid_cargos)
        weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(0.25, 0.75), 2)
        volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(0.25, 0.75), 3)
        req_vehicle_type = trip_ctx["vehicle_type"] if rng.random() < 0.5 else None

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]
        lead_min = rng.randint(30, 360)
        buf_min = 120
        slack_min = rng.randint(120, 720)

        if mode == "WEIGHT_OVERLOAD":
            weight_kg = round(trip_ctx["vehicle_max_weight_kg"] * rng.uniform(1.05, 1.50), 2)
        elif mode == "VOLUME_OVERLOAD":
            volume_m3 = round(trip_ctx["vehicle_max_volume_m3"] * rng.uniform(1.05, 1.50), 3)
        elif mode == "ROUTE_MISMATCH":
            other_cities = [
                c[0] for c in CORRIDORS
                if normalize_text(c[0]) != normalize_text(trip_ctx["first_trip_destination"])
            ]
            ship_origin = rng.choice(other_cities)
        elif mode == "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL":
            lead_min = -rng.randint(30, 240)
            buf_min = max(120, abs(lead_min) + 90)
        elif mode == "PICKUP_AFTER_RETURN_DEPARTURE":
            lead_min = rng.randint(120, 360)
            buf_min = -rng.randint(15, 60)
        elif mode == "INSUFFICIENT_TURNAROUND_TIME":
            lead_min = 0
            buf_min = rng.randint(30, 50)
        elif mode == "DEADLINE_EXCEEDED":
            slack_min = -rng.randint(30, 360)
        elif mode == "VEHICLE_TYPE_MISMATCH":
            other_types = [t for t in REGULAR_VEHICLE_TYPES if t != trip_ctx["vehicle_type"]]
            req_vehicle_type = rng.choice(other_types)
        elif mode == "CARGO_NOT_ALLOWED":
            if not allowed_cargos:
                trip_ctx["allowed_cargos"] = ["Frozen Goods"]
                trip_ctx["vehicle_allowed_cargo_types"] = "Frozen Goods"
            disallowed = [c for c in PRESET_CARGO_TYPES if c not in trip_ctx["allowed_cargos"]]
            cargo_type = rng.choice(disallowed)

        pickup_dt = round_to_minutes(est_t1_arr_dt + timedelta(minutes=lead_min))
        ret_dep_dt = round_to_minutes(pickup_dt + timedelta(minutes=buf_min))
        ret_arr_dt = round_to_minutes(ret_dep_dt + timedelta(minutes=ret_dur_min))
        deadline_dt = round_to_minutes(ret_arr_dt + timedelta(minutes=slack_min))

        row = build_candidate_row_v3b(
            trip_ctx,
            1,
            scenario_profile=f"ineligible_{mode.lower()}",
            shipment_origin=ship_origin,
            shipment_destination=ship_dest,
            shipment_status=ELIGIBLE_SHIPMENT_STATUS,
            cargo_type=cargo_type,
            weight_kg=weight_kg,
            volume_m3=volume_m3,
            required_vehicle_type=req_vehicle_type,
            pickup_dt=pickup_dt,
            ret_dep_dt=ret_dep_dt,
            deadline_dt=deadline_dt,
        )
        row["split"] = "ineligible_rule_check"
        eligible, reason = check_eligibility(row)
        assert not eligible, f"Ineligible V3B row {i} unexpectedly passed for mode={mode}"

        row["is_operationally_eligible"] = 0
        row["eligibility_reason"] = reason
        rows.append(row)
        reason_counts[reason] = reason_counts.get(reason, 0) + 1

    return rows, reason_counts


def compute_summary_statistics_v3b(eligible_rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    numeric_cols = [c for c in ML_FEATURE_COLUMNS if c != "vehicle_inspection_status"]
    ranges: Dict[str, Dict[str, Any]] = {}
    for col in numeric_cols:
        vals = sorted(float(r[col]) for r in eligible_rows)
        n = len(vals)
        ranges[col] = {
            "min": round(vals[0], 6),
            "p1": round(vals[max(0, int(0.01 * (n - 1)))], 6),
            "p50": round(vals[n // 2], 6),
            "p99": round(vals[min(n - 1, int(0.99 * (n - 1)))], 6),
            "max": round(vals[-1], 6),
        }

    insp_counts: Dict[str, int] = {}
    for cat in ELIGIBLE_INSPECTION_STATUSES:
        insp_counts[cat] = sum(1 for r in eligible_rows if r["vehicle_inspection_status"] == cat)

    cov = {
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

    for r in eligible_rows:
        w = float(r["weight_utilization_ratio"])
        v = float(r["volume_utilization_ratio"])
        u_avg = 0.5 * (w + v)
        u_imb = abs(w - v)
        u_max = max(w, v)
        turn = float(r["turnaround_time_hours"])
        buf = float(r["pickup_to_departure_buffer_hours"])
        dur = float(r["estimated_return_duration_hours"])
        slack = float(r["delivery_deadline_slack_hours"])
        rel_s = slack / max(dur, 1.0)
        insp = r["vehicle_inspection_status"]

        is_tight = (slack <= 0.5) or (rel_s < 0.15)
        is_long_turn = turn >= 24.0
        is_short_turn = turn <= 2.5

        if 1.0 <= turn <= 2.5:
            cov["turnaround_1_to_2_5h"] += 1
        if 24.0 <= turn <= 72.0:
            cov["turnaround_24_to_72h"] += 1
        if turn > 36.0:
            cov["turnaround_above_36h"] += 1
        if slack <= 0.5:
            cov["slack_0_to_0_5h"] += 1
        if rel_s < 0.08:
            cov["rel_slack_below_0_08"] += 1
        if rel_s < 0.15:
            cov["rel_slack_below_0_15"] += 1
        if rel_s < 0.25:
            cov["rel_slack_below_0_25"] += 1
        if is_tight and dur <= 6.0:
            cov["tight_slack_short_trip_6h"] += 1
        if is_tight and dur >= 12.0:
            cov["tight_slack_long_trip_12h"] += 1
        if abs(buf - 2.0) < 1e-6:
            cov["pickup_buffer_2h"] += 1
        if w < 0.12 or v < 0.12:
            cov["ultra_low_fill_below_0_12"] += 1
        if u_max >= 0.94:
            cov["near_full_0_94_to_1_00"] += 1
        if u_imb >= 0.50:
            cov["weight_volume_imbalance_0_50"] += 1

        if is_tight and is_long_turn:
            cov["compound_tight_deadline_long_turnaround"] += 1
        if is_tight and is_short_turn:
            cov["compound_tight_deadline_short_turnaround"] += 1
        if u_max >= 0.94 and insp == "needs_attention":
            cov["compound_near_full_needs_attention"] += 1
        if u_max >= 0.85 and dur >= 20.0:
            cov["compound_high_util_long_trip"] += 1
        if u_imb >= 0.50 and is_tight:
            cov["compound_imbalance_tight_deadline"] += 1
        if u_avg < 0.15 and is_long_turn:
            cov["compound_low_util_long_turnaround"] += 1

    return {
        "feature_ranges": ranges,
        "inspection_counts": insp_counts,
        "scenario_coverage_counts": cov,
        "scenario_coverage_shares": {k: round(val / len(eligible_rows), 4) for k, val in cov.items()},
    }


def write_csv(path: Path, columns: List[str], rows: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r[k] for k in columns})


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Nexus Opportunity Engine V3B datasets.")
    default_out = Path(__file__).resolve().parent.parent / "data" / "generated"
    parser.add_argument("--out-dir", type=Path, default=default_out)
    parser.add_argument("--eligible-count", type=int, default=TARGET_ELIGIBLE_SAMPLES)
    parser.add_argument("--ineligible-count", type=int, default=TARGET_INELIGIBLE_SAMPLES)
    parser.add_argument("--seed", type=int, default=MASTER_SEED)
    args = parser.parse_args()

    eligible_rows, stats = generate_eligible_dataset_v3b(args.eligible_count, args.seed)
    ineligible_rows, inelig_counts = generate_ineligible_dataset_v3b(args.ineligible_count, args.seed + 1)

    eligible_path = args.out_dir / "opportunity_eligible_v3b.csv"
    ineligible_path = args.out_dir / "opportunity_ineligible_v3b.csv"
    metadata_path = args.out_dir / "dataset_metadata_v3b.json"

    write_csv(eligible_path, ELIGIBLE_CSV_COLUMNS, eligible_rows)
    write_csv(ineligible_path, INELIGIBLE_CSV_COLUMNS, ineligible_rows)

    total_pos = sum(r[TARGET_COLUMN] for r in eligible_rows)
    pos_rate = total_pos / len(eligible_rows)
    summary = compute_summary_statistics_v3b(eligible_rows)

    split_sets: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    trip_sets: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    ship_sets: Dict[str, Set[str]] = {"train": set(), "validation": set(), "test": set()}
    feat_sets: Dict[str, Set[Tuple[Any, ...]]] = {"train": set(), "validation": set(), "test": set()}
    for r in eligible_rows:
        sp = r["split"]
        split_sets[sp].add(r["scenario_group_id"])
        trip_sets[sp].add(r["trip_group_id"])
        ship_sets[sp].add(r["shipment_group_id"])
        feat_sets[sp].add(_feature_signature(r))

    leakage_checks = {
        "scenario_group_overlap": len(split_sets["train"] & split_sets["validation"])
        + len(split_sets["train"] & split_sets["test"])
        + len(split_sets["validation"] & split_sets["test"]),
        "trip_group_overlap": len(trip_sets["train"] & trip_sets["validation"])
        + len(trip_sets["train"] & trip_sets["test"])
        + len(trip_sets["validation"] & trip_sets["test"]),
        "shipment_group_overlap": len(ship_sets["train"] & ship_sets["validation"])
        + len(ship_sets["train"] & ship_sets["test"])
        + len(ship_sets["validation"] & ship_sets["test"]),
        "exact_feature_row_overlap": len(feat_sets["train"] & feat_sets["validation"])
        + len(feat_sets["train"] & feat_sets["test"])
        + len(feat_sets["validation"] & feat_sets["test"]),
    }

    metadata = {
        "dataset_version": DATASET_VERSION,
        "generator_version": GENERATOR_VERSION,
        "master_seed": args.seed,
        "ineligible_seed": args.seed + 1,
        "target_column": TARGET_COLUMN,
        "target_semantics": TARGET_SEMANTICS,
        "simulation_disclaimer": (
            "Synthetic dataset V3B generated locally for Nexus Opportunity Engine V3B model "
            "development. Target 'opportunity_suitability' represents simulated_operational_suitability "
            "computed from a documented mathematical latent-utility function + Gaussian noise (sigma=0.55); "
            "it is NOT real booking probability, NOT real customer acceptance probability, "
            "NOT actual company profit, and NOT real-world operational success probability."
        ),
        "known_limitations": [
            "Labels are simulated from mathematical latent utility + Gaussian noise, not real historical dispatch/booking outcomes.",
            "estimated_return_duration_hours uses Trip 1 planned duration as a pre-arrival return proxy without live traffic.",
            "Regime proportions are deliberately enriched across extremes and compound hazards rather than natural dispatch frequency.",
        ],
        "ml_feature_columns": ML_FEATURE_COLUMNS,
        "additional_columns": ADDITIONAL_V3B_CONTEXT_COLUMNS,
        "derived_features_planned_for_pipeline": [
            "relative_deadline_slack",
            "utilization_mean",
            "utilization_imbalance",
            "max_utilization_ratio",
        ],
        "size_justification": (
            "18,000 eligible rows (~4,000 atomic scenario groups of 4-5 candidates) ensures each "
            "15% Validation/Test split (~2,700 rows) retains meaningful statistical power across "
            "all expanded boundaries (turnaround up to 72h, slack 0-0.5h, near-full >=0.94, imbalance >=0.50) "
            "and 6 multi-risk compound scenarios."
        ),
        "eligible_stats": {
            "total_rows": len(eligible_rows),
            "total_groups": stats["total_groups"],
            "positive_count": total_pos,
            "negative_count": len(eligible_rows) - total_pos,
            "positive_rate": round(pos_rate, 6),
            "splits": stats["splits"],
        },
        "ineligible_stats": {
            "total_rows": len(ineligible_rows),
            "reason_counts": inelig_counts,
        },
        "feature_ranges": summary["feature_ranges"],
        "inspection_counts": summary["inspection_counts"],
        "scenario_coverage_counts": summary["scenario_coverage_counts"],
        "scenario_coverage_shares": summary["scenario_coverage_shares"],
        "label_generation_parameters": LABEL_PARAMETERS_V3B,
        "leakage_validation_results": leakage_checks,
    }

    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(
        f"Generated V3B ({DATASET_VERSION}): {len(eligible_rows)} eligible rows "
        f"({stats['total_groups']} groups, pos={total_pos} [{pos_rate:.2%}], "
        f"neg={len(eligible_rows) - total_pos}) and {len(ineligible_rows)} ineligible rows in {args.out_dir}"
    )


if __name__ == "__main__":
    main()
