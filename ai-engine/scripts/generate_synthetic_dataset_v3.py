#!/usr/bin/env python3
"""Nexus Opportunity Engine — Synthetic Dataset Generator V3A.

Key improvements over V2 while strictly keeping the 8-feature Express contract intact:
1. Application-aligned pickup_to_departure_buffer_hours (~65% at 2.0h default, ~35% custom 0.5-12h).
2. Enriched tight relative deadline slack (< 0.25) and ultra-low utilization (< 0.12) regimes.
3. Correlated scenario-group operational context (corridor shift regime & business-hour clustering)
   plus near-similar competing candidates inside each scenario_group_id for meaningful NDCG@3 ranking.
4. De-dominated, interaction-rich latent utility balancing utilization, turnaround, deadline safety,
   inspection status, and payload/buffer interactions with realistic Gaussian noise.
5. Deterministic, leak-free 70/15/15 group-stratified split (seed=20261207).

Target 'opportunity_suitability' remains a synthetic simulated label (NOT real booking probability
and NOT profitability/financial margin).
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

DATASET_VERSION = "3.0.0"
MASTER_SEED = 20261207
TARGET_ELIGIBLE_SAMPLES = 15000
TARGET_INELIGIBLE_SAMPLES = 1500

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

MIN_TURNAROUND_HOURS = 1.0
MIN_PICKUP_LEAD_TIME_HOURS = 0.0
MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 0.5
MIN_DEADLINE_SLACK_HOURS = 0.0

# Exact 8 raw features matching Express & FastAPI contract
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
    "scenario_regime",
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


def compute_latent_utility_components_v3(row: Dict[str, Any]) -> Dict[str, float]:
    """Auditable, de-dominated V3A latent utility breakdown.

    Improvements over V2:
    - Deadline term saturates cleanly above safe buffer (rel_slack >= 0.8), eliminating
      unrealistic multi-day slack dominance while preserving sharp tight-deadline penalty.
    - Stronger utilization inverted-U, cubic/weight imbalance, and near-full squeeze.
    - Stronger turnaround inverted-U (short unloading rush + long idle holding cost).
    - Meaningful operational interactions (utilization*turnaround, tight_slack*trip_risk,
      heavy_load*tight_buffer, needs_attention*cross_island_or_heavy).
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
    if insp == "fit":
        insp_term = 0.55
    elif insp == "unknown":
        insp_term = -0.15
    else:  # needs_attention
        insp_term = -0.85

    pref_term = 0.20 if row["has_vehicle_preference"] == 1 else 0.0

    # 1. Utilization (inverted-U around u_avg = 0.70, ultra-low decay, near-full & imbalance penalty)
    util_term = (
        1.65
        - 5.20 * ((u_avg - 0.70) ** 2)
        - 1.55 * math.exp(-11.0 * u_avg)
        - 4.80 * max(0.0, u_avg - 0.87)
        - 1.35 * u_imb
        - 0.85 * max(0.0, u_max - 0.94)
    )

    # 2. Turnaround inverted-U (short rush penalty 1-2.5h, sweet spot 4-11h, idle wait >12h)
    turnaround_term = (
        -2.10 * math.exp(-0.80 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
        - 0.095 * max(0.0, t_turn - 12.0)
    )

    # 3. Pickup-to-departure buffer (tight loading <1.5h, prolonged staging >6h)
    pickup_buffer_term = (
        -0.95 * math.exp(-1.10 * max(0.0, b_pickup - MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS))
        - 0.045 * max(0.0, b_pickup - 6.0)
    )

    # 4. De-dominated deadline slack: sharp penalty when tight (<0.25 rel or <2h), fast saturation above rel_slack >= 0.80
    deadline_term = (
        0.48 * min(rel_slack, 0.80)
        + 0.14 * min(math.log1p(max(0.0, s_dead)), 1.50)
        - 1.35 * math.exp(-5.20 * rel_slack)
        - 0.55 * math.exp(-1.50 * max(0.0, s_dead))
    )

    # 5. Strengthened operational interactions
    sweet_util = max(0.0, 1.0 - 2.4 * abs(u_avg - 0.68))
    if 3.5 <= t_turn <= 11.5:
        healthy_turn = 1.0
    else:
        dist_turn = (3.5 - t_turn) if t_turn < 3.5 else (t_turn - 11.5)
        healthy_turn = max(0.0, 1.0 - 0.12 * dist_turn)

    tight_slack_severity = max(0.0, 0.25 - rel_slack) * 4.0  # 0..1 when rel_slack in [0, 0.25]
    rush_factor = 1.0 + math.exp(-0.70 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
    long_trip_factor = 1.0 + 0.025 * max(0.0, d_trip - 6.0)
    needs_attn_heavy_long = (
        -0.55 if (insp == "needs_attention" and (d_trip >= 20.0 or u_max >= 0.85)) else 0.0
    )

    interaction_term = (
        0.75 * sweet_util * healthy_turn
        - 1.05 * tight_slack_severity * rush_factor * long_trip_factor
        - 0.65 * max(0.0, u_max - 0.72) * math.exp(-1.10 * max(0.0, b_pickup - 0.5))
        - 0.75 * u_imb * math.exp(-0.50 * max(0.0, t_turn - MIN_TURNAROUND_HOURS))
        + needs_attn_heavy_long
    )

    intercept = -0.32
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


def compute_latent_utility_and_sample_v3(row: Dict[str, Any], rng: random.Random) -> int:
    comps = compute_latent_utility_components_v3(row)
    noise = rng.gauss(0.0, 0.55)
    p = sigmoid(comps["deterministic_logit"] + noise)
    return 1 if rng.random() < p else 0


def build_base_trip_context_v3(
    rng: random.Random,
    scenario_idx: int,
    *,
    force_vehicle_status: Optional[str] = None,
    force_inspection_status: Optional[str] = None,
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
        eligible_corridors = CORRIDORS

    corridor = rng.choice(eligible_corridors)
    if rng.random() < 0.5:
        t1_origin, t1_dest, corridor_tier, min_dur, max_dur = corridor
    else:
        t1_dest, t1_origin, corridor_tier, min_dur, max_dur = corridor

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
            ELIGIBLE_INSPECTION_STATUSES, weights=[0.58, 0.24, 0.18], k=1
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

    # Scenario-level anchor regimes to correlate candidates inside the same scenario_group_id
    group_base_slack_regime = rng.choices(["tight", "medium", "comfortable"], weights=[0.26, 0.46, 0.28], k=1)[0]
    group_base_turn_min = rng.randint(180, 900) if regime != "urban_peak" else rng.randint(90, 480)

    return {
        "scenario_group_id": f"SCN3-{scenario_idx:05d}",
        "trip_group_id": f"TRP3-{scenario_idx:05d}",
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


def sample_utilization_pair_v3(
    rng: random.Random,
    fleet_tier: str,
    anchor_util: Optional[Tuple[float, float]] = None,
) -> Tuple[float, float]:
    """Sample utilization with enriched ultra_low (<0.12) across all fleets and optional near-tie anchor."""
    if anchor_util is not None:
        # Competitive near-similar candidate inside scenario_group_id (+/- 0.08 perturbation)
        w_ratio = anchor_util[0] + rng.uniform(-0.08, 0.08)
        v_ratio = anchor_util[1] + rng.uniform(-0.08, 0.08)
        return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))

    if fleet_tier == "special_heavy":
        weights = [0.32, 0.22, 0.24, 0.10, 0.12]
    else:
        weights = [0.22, 0.20, 0.30, 0.15, 0.13]

    profile = rng.choices(
        ["ultra_low", "low", "efficient", "near_full", "skewed"],
        weights=weights,
        k=1,
    )[0]

    if profile == "ultra_low":
        w_ratio = rng.uniform(0.01, 0.115)
        v_ratio = min(0.24, max(0.01, w_ratio * rng.uniform(0.6, 2.2) + rng.uniform(0.0, 0.05)))
    elif profile == "low":
        w_ratio = rng.uniform(0.12, 0.42)
        v_ratio = min(0.58, max(0.08, w_ratio + rng.uniform(-0.14, 0.16)))
    elif profile == "efficient":
        w_ratio = rng.uniform(0.45, 0.84)
        v_ratio = min(0.90, max(0.35, w_ratio + rng.uniform(-0.14, 0.14)))
    elif profile == "near_full":
        w_ratio = rng.uniform(0.85, 1.00)
        v_ratio = min(1.00, max(0.68, w_ratio + rng.uniform(-0.14, 0.10)))
    else:
        if rng.random() < 0.5:
            w_ratio = rng.uniform(0.65, 0.97)
            v_ratio = rng.uniform(0.05, 0.35)
        else:
            w_ratio = rng.uniform(0.04, 0.35)
            v_ratio = rng.uniform(0.65, 0.97)

    return min(1.0, max(0.01, w_ratio)), min(1.0, max(0.01, v_ratio))


def sample_timeline_v3(
    rng: random.Random,
    trip_ctx: Dict[str, Any],
    anchor_timeline: Optional[Tuple[int, int, int]] = None,
) -> Tuple[int, int, int]:
    """Generate correlated, application-aligned (lead_min, buf_min, slack_min).

    - ~65% of rows use exact pickup_to_departure_buffer = 2.0h (120 mins) matching Express default.
    - ~25% of rows target tight_rel_slack < 0.25.
    - Supports near-similar sibling candidates inside a group to make ranking non-trivial.
    """
    dur_hours = max(1.0, trip_ctx["_return_dur_minutes"] / 60.0)

    if anchor_timeline is not None:
        base_lead, base_buf, base_slack = anchor_timeline
        # Preserve 2.0h buffer when anchored at 2.0h
        buf_min = 120 if base_buf == 120 and rng.random() < 0.85 else max(30, min(720, base_buf + rng.randint(-45, 45)))
        turn_min = max(60, min(2160, base_lead + base_buf + rng.randint(-90, 90)))
        if buf_min > turn_min:
            buf_min = max(30, turn_min)
            turn_min = max(60, turn_min)
        lead_min = max(0, turn_min - buf_min)
        slack_min = max(0, min(4320, base_slack + rng.randint(-90, 90)))
        return lead_min, buf_min, slack_min

    # 1. Pickup buffer aligned with Express 2.0h default (65% exact 120 mins)
    r_buf = rng.random()
    if r_buf < 0.65:
        buf_min = 120
    elif r_buf < 0.78:
        buf_min = rng.randint(30, 119)
    elif r_buf < 0.92:
        buf_min = rng.randint(121, 360)
    else:
        buf_min = rng.randint(361, 720)

    # 2. Turnaround correlated with scenario group anchor + regime
    regime = trip_ctx["scenario_regime"]
    group_turn = trip_ctx["_group_turn_min"]
    r_turn = rng.random()
    if r_turn < 0.16:
        # Short turnaround 1..2.5h
        turn_min = rng.randint(60, 150)
    elif r_turn < 0.72:
        # Correlated around group anchor with local jitter
        jitter = rng.randint(-150, 180)
        base = group_turn if regime != "overnight_transfer" else max(240, group_turn)
        turn_min = max(90, min(900, base + jitter))
    else:
        # Long turnaround 14..36h
        turn_min = rng.randint(840, 2160)

    if buf_min > turn_min:
        if buf_min <= 240:
            turn_min = max(60, buf_min)
        else:
            buf_min = max(30, turn_min)
    lead_min = max(0, turn_min - buf_min)

    # 3. Relative deadline slack correlated with group slack regime + explicit tight (<0.25) coverage
    group_slack_reg = trip_ctx["_group_slack_regime"]
    if rng.random() < 0.70:
        slack_reg = group_slack_reg
    else:
        slack_reg = rng.choices(["tight", "medium", "comfortable"], weights=[0.26, 0.46, 0.28], k=1)[0]

    if slack_reg == "tight":
        rel_slack = rng.uniform(0.01, 0.245)
    elif slack_reg == "medium":
        rel_slack = rng.uniform(0.25, 1.40)
    else:
        rel_slack = rng.uniform(1.40, 3.20)

    slack_hours = min(72.0, rel_slack * dur_hours)
    slack_min = max(0, min(4320, int(round(slack_hours * 60))))
    return lead_min, buf_min, slack_min


def build_candidate_row_v3(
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
        "scenario_regime": trip_ctx["scenario_regime"],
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


def generate_eligible_dataset_v3(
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
            group_size = rng.randint(3, 6)
            if total_rows + group_size > target_samples:
                group_size = remaining_needed

        trip_ctx = build_base_trip_context_v3(rng, scenario_idx)
        allowed_cargos = trip_ctx["allowed_cargos"]
        valid_cargos = allowed_cargos if allowed_cargos else PRESET_CARGO_TYPES

        est_t1_arr_dt = trip_ctx["_t1_arr_dt"]
        ret_dur_min = trip_ctx["_return_dur_minutes"]

        anchor_util: Optional[Tuple[float, float]] = None
        anchor_timeline: Optional[Tuple[int, int, int]] = None

        group_rows: List[Dict[str, Any]] = []
        for cand_idx in range(1, group_size + 1):
            # Cand 2 often shares near-similar attributes with Cand 1 to test ranking precision
            use_anchor = cand_idx == 2 and anchor_util is not None and rng.random() < 0.70

            w_ratio, v_ratio = sample_utilization_pair_v3(
                rng, trip_ctx["fleet_tier"], anchor_util=anchor_util if use_anchor else None
            )
            lead_min, buf_min, slack_min = sample_timeline_v3(
                rng, trip_ctx, anchor_timeline=anchor_timeline if use_anchor else None
            )

            if cand_idx == 1:
                anchor_util = (w_ratio, v_ratio)
                anchor_timeline = (lead_min, buf_min, slack_min)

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

            row = build_candidate_row_v3(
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
            assert eligible, f"Generated V3 eligible row failed check_eligibility: {reason}"

            row[TARGET_COLUMN] = compute_latent_utility_and_sample_v3(row, rng)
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


def generate_ineligible_dataset_v3(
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

        trip_ctx = build_base_trip_context_v3(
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

        row = build_candidate_row_v3(
            trip_ctx,
            1,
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
        assert not eligible, f"Ineligible row {i} unexpectedly passed for mode={mode}"

        row["is_operationally_eligible"] = 0
        row["eligibility_reason"] = reason
        rows.append(row)
        reason_counts[reason] = reason_counts.get(reason, 0) + 1

    return rows, reason_counts


def write_csv(path: Path, columns: List[str], rows: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=columns)
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r[k] for k in columns})


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Nexus Opportunity Engine V3A datasets.")
    default_out = Path(__file__).resolve().parent.parent / "data" / "generated"
    parser.add_argument("--out-dir", type=Path, default=default_out)
    parser.add_argument("--eligible-count", type=int, default=TARGET_ELIGIBLE_SAMPLES)
    parser.add_argument("--ineligible-count", type=int, default=TARGET_INELIGIBLE_SAMPLES)
    parser.add_argument("--seed", type=int, default=MASTER_SEED)
    args = parser.parse_args()

    eligible_rows, stats = generate_eligible_dataset_v3(args.eligible_count, args.seed)
    ineligible_rows, inelig_counts = generate_ineligible_dataset_v3(args.ineligible_count, args.seed + 1)

    eligible_path = args.out_dir / "opportunity_eligible_v3.csv"
    ineligible_path = args.out_dir / "opportunity_ineligible_v3.csv"
    metadata_path = args.out_dir / "dataset_metadata_v3.json"

    write_csv(eligible_path, ELIGIBLE_CSV_COLUMNS, eligible_rows)
    write_csv(ineligible_path, INELIGIBLE_CSV_COLUMNS, ineligible_rows)

    total_pos = sum(r[TARGET_COLUMN] for r in eligible_rows)
    pos_rate = total_pos / len(eligible_rows)

    metadata = {
        "dataset_version": DATASET_VERSION,
        "master_seed": args.seed,
        "ineligible_seed": args.seed + 1,
        "simulation_disclaimer": (
            "Synthetic dataset V3A generated locally for Nexus Opportunity Engine model improvement. "
            "Target 'opportunity_suitability' is a simulated latent-utility label (NOT real booking "
            "probability and NOT profitability/financial margin). Proportions across regimes reflect "
            "scenario coverage, not empirical dispatch frequencies."
        ),
        "known_limitations": [
            "Labels are derived from a mathematical latent utility function + Gaussian noise (sigma=0.55), not real historical dispatch/booking outcomes.",
            "estimated_return_duration_hours uses Trip 1 planned duration as a pre-arrival return duration proxy without live traffic or port ferry schedules.",
            "Does not include freight pricing, shipper/carrier negotiation dynamics, or driver hours-of-service regulations.",
        ],
        "v3a_improvements": [
            "pickup_to_departure_buffer_hours aligned with Express 2.0h default (~65% exact 2.0h, ~35% custom 0.5-12h).",
            "Enriched tight_rel_slack < 0.25 (~25%) and ultra_low_fill < 0.12 (~22-32%) across regular and special_heavy fleets.",
            "Correlated scenario_regime & anchor timing/utilization for competitive intra-group ranking.",
            "De-dominated deadline slack utility (saturates above rel_slack >= 0.80) and strengthened operational interactions.",
        ],
        "ml_feature_columns": ML_FEATURE_COLUMNS,
        "derived_features_inside_pipeline": [
            "relative_deadline_slack",
            "utilization_mean",
            "utilization_imbalance",
            "max_utilization_ratio",
        ],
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
    }

    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(
        f"Generated V3: {len(eligible_rows)} eligible rows ({stats['total_groups']} groups, "
        f"pos={total_pos} [{pos_rate:.2%}], neg={len(eligible_rows) - total_pos}) "
        f"and {len(ineligible_rows)} ineligible rows in {args.out_dir}"
    )


if __name__ == "__main__":
    main()
