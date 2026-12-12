"""Isolated deterministic operational risk flag assessment for Nexus Load V3B.

This module is completely independent of scikit-learn, joblib artifacts, and ML
prediction scores. It evaluates the exact 8 raw candidate features to emit
transparent, JSON-serializable operational risk warnings without modifying scores
or silently rejecting otherwise eligible candidates.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any, Dict, List, Sequence

FLAG_VERSION = "1.0.0"

REQUIRED_RAW_FEATURES: tuple[str, ...] = (
    "weight_utilization_ratio",
    "volume_utilization_ratio",
    "turnaround_time_hours",
    "pickup_to_departure_buffer_hours",
    "estimated_return_duration_hours",
    "delivery_deadline_slack_hours",
    "has_vehicle_preference",
    "vehicle_inspection_status",
)

ELIGIBLE_INSPECTION_STATUSES: tuple[str, ...] = (
    "fit",
    "unknown",
    "needs_attention",
)

# Canonical stable flag emission order for consistent downstream rendering
FLAG_ORDER: tuple[str, ...] = (
    "INSPECTION_NEEDS_ATTENTION",
    "TIGHT_DEADLINE_RISK",
    "EXTREME_UTILIZATION_95PLUS",
    "LONG_IDLE_TURNAROUND",
    "WEIGHT_VOLUME_IMBALANCE",
)

# Threshold constants aligned with V3B domain & Express eligibility semantics
TIGHT_DEADLINE_HIGH_ABS_HOURS = 0.5
TIGHT_DEADLINE_HIGH_REL_SLACK = 0.08
TIGHT_DEADLINE_MEDIUM_REL_SLACK = 0.15
RELATIVE_SLACK_MIN_DENOM_HOURS = 1.0

INSPECTION_COMPOUND_DURATION_HOURS = 20.0
INSPECTION_COMPOUND_UTILIZATION = 0.85

LONG_IDLE_TURNAROUND_MEDIUM_HOURS = 24.0
LONG_IDLE_TURNAROUND_HIGH_HOURS = 48.0

EXTREME_UTILIZATION_THRESHOLD = 0.95
WEIGHT_VOLUME_IMBALANCE_THRESHOLD = 0.50


class RiskFlagValidationError(ValueError):
    """Raised when candidate inputs fail required contract or sanity validation."""


def _validate_numeric_field(
    payload: Mapping[str, Any],
    field_name: str,
    *,
    min_val: float | None = None,
    exclusive_min: float | None = None,
    max_val: float | None = None,
) -> float:
    raw = payload[field_name]
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise RiskFlagValidationError(
            f"Field '{field_name}' must be a finite number, got {type(raw).__name__}"
        )
    val = float(raw)
    if not math.isfinite(val):
        raise RiskFlagValidationError(
            f"Field '{field_name}' must be finite (no NaN or Infinity), got {raw!r}"
        )
    if exclusive_min is not None and val <= exclusive_min:
        raise RiskFlagValidationError(
            f"Field '{field_name}' must be > {exclusive_min}, got {val}"
        )
    if min_val is not None and val < min_val:
        raise RiskFlagValidationError(
            f"Field '{field_name}' must be >= {min_val}, got {val}"
        )
    if max_val is not None and val > max_val:
        raise RiskFlagValidationError(
            f"Field '{field_name}' must be <= {max_val}, got {val}"
        )
    return val


def validate_candidate_features(candidate: Mapping[str, Any]) -> Dict[str, Any]:
    """Validate the 8-feature external contract and return normalized values."""
    if not isinstance(candidate, Mapping):
        raise RiskFlagValidationError(
            f"Candidate payload must be a mapping, got {type(candidate).__name__}"
        )

    missing = [field for field in REQUIRED_RAW_FEATURES if field not in candidate]
    if missing:
        raise RiskFlagValidationError(
            f"Missing required candidate feature(s): {', '.join(missing)}"
        )

    w_util = _validate_numeric_field(candidate, "weight_utilization_ratio", min_val=0.0, max_val=1.0)
    v_util = _validate_numeric_field(candidate, "volume_utilization_ratio", min_val=0.0, max_val=1.0)
    turnaround = _validate_numeric_field(candidate, "turnaround_time_hours", min_val=0.0)
    pickup_buffer = _validate_numeric_field(candidate, "pickup_to_departure_buffer_hours", min_val=0.0)
    return_duration = _validate_numeric_field(candidate, "estimated_return_duration_hours", exclusive_min=0.0)
    deadline_slack = _validate_numeric_field(candidate, "delivery_deadline_slack_hours", min_val=0.0)

    raw_pref = candidate["has_vehicle_preference"]
    if isinstance(raw_pref, bool) or not isinstance(raw_pref, int) or raw_pref not in (0, 1):
        raise RiskFlagValidationError(
            f"Field 'has_vehicle_preference' must be integer 0 or 1, got {raw_pref!r}"
        )

    raw_insp = candidate["vehicle_inspection_status"]
    if not isinstance(raw_insp, str) or not raw_insp.strip():
        raise RiskFlagValidationError(
            "Field 'vehicle_inspection_status' must be a non-empty string"
        )
    inspection = raw_insp.strip().lower()
    if inspection not in ELIGIBLE_INSPECTION_STATUSES:
        if inspection == "not_roadworthy":
            raise RiskFlagValidationError(
                "Invalid vehicle_inspection_status 'not_roadworthy': vehicles marked "
                "not_roadworthy must be rejected during operational eligibility filtering"
            )
        raise RiskFlagValidationError(
            f"Invalid vehicle_inspection_status '{raw_insp}'. "
            f"Allowed eligible categories: {', '.join(ELIGIBLE_INSPECTION_STATUSES)}"
        )

    return {
        "weight_utilization_ratio": w_util,
        "volume_utilization_ratio": v_util,
        "turnaround_time_hours": turnaround,
        "pickup_to_departure_buffer_hours": pickup_buffer,
        "estimated_return_duration_hours": return_duration,
        "delivery_deadline_slack_hours": deadline_slack,
        "has_vehicle_preference": raw_pref,
        "vehicle_inspection_status": inspection,
    }


def compute_relative_deadline_slack(
    delivery_deadline_slack_hours: float,
    estimated_return_duration_hours: float,
) -> float:
    """Compute relative_deadline_slack identically to V3B feature engineering & dataset rules."""
    safe_duration = max(float(estimated_return_duration_hours), RELATIVE_SLACK_MIN_DENOM_HOURS)
    return float(delivery_deadline_slack_hours) / safe_duration


def _make_flag(
    *,
    code: str,
    severity: str,
    title: str,
    description: str,
    evidence: Dict[str, Any],
    threshold: Dict[str, Any],
) -> Dict[str, Any]:
    return {
        "code": code,
        "severity": severity,
        "title": title,
        "description": description,
        "evidence": evidence,
        "threshold": threshold,
        "flag_version": FLAG_VERSION,
    }


def evaluate_operational_risk_flags(candidate: Mapping[str, Any]) -> Dict[str, Any]:
    """Evaluate deterministic operational risk flags on one valid 8-feature candidate.

    Flags never inspect or alter ML suitability scores, do not suppress each other,
    and do not compute a combined ML risk probability.
    """
    clean = validate_candidate_features(candidate)

    w_util = clean["weight_utilization_ratio"]
    v_util = clean["volume_utilization_ratio"]
    turnaround = clean["turnaround_time_hours"]
    return_duration = clean["estimated_return_duration_hours"]
    slack = clean["delivery_deadline_slack_hours"]
    inspection = clean["vehicle_inspection_status"]

    rel_slack = compute_relative_deadline_slack(slack, return_duration)
    max_util = max(w_util, v_util)
    imbalance = abs(w_util - v_util)

    flags_by_code: Dict[str, Dict[str, Any]] = {}

    # 1. INSPECTION_NEEDS_ATTENTION (operational warning, distinct from Express 'not_roadworthy' rejection)
    if inspection == "needs_attention":
        compound_escalation = (
            return_duration >= INSPECTION_COMPOUND_DURATION_HOURS
            or max_util >= INSPECTION_COMPOUND_UTILIZATION
        )
        severity = "high" if compound_escalation else "medium"
        flags_by_code["INSPECTION_NEEDS_ATTENTION"] = _make_flag(
            code="INSPECTION_NEEDS_ATTENTION",
            severity=severity,
            title="Vehicle inspection needs attention",
            description=(
                "Assigned vehicle inspection status is 'needs_attention'. "
                "The vehicle remains operationally eligible (unlike 'not_roadworthy'), "
                "but maintenance verification is advised before dispatch"
                + (
                    ", especially given the long return duration or high utilization."
                    if compound_escalation
                    else "."
                )
            ),
            evidence={
                "vehicle_inspection_status": inspection,
                "estimated_return_duration_hours": round(return_duration, 6),
                "max_utilization_ratio": round(max_util, 6),
                "compound_escalation_triggered": compound_escalation,
            },
            threshold={
                "status_trigger": "needs_attention",
                "high_severity_if_return_duration_hours_gte": INSPECTION_COMPOUND_DURATION_HOURS,
                "high_severity_if_max_utilization_gte": INSPECTION_COMPOUND_UTILIZATION,
            },
        )

    # 2. TIGHT_DEADLINE_RISK
    if slack <= TIGHT_DEADLINE_HIGH_ABS_HOURS or rel_slack < TIGHT_DEADLINE_HIGH_REL_SLACK:
        reasons = []
        if slack <= TIGHT_DEADLINE_HIGH_ABS_HOURS:
            reasons.append("absolute_slack_lte_0.5h")
        if rel_slack < TIGHT_DEADLINE_HIGH_REL_SLACK:
            reasons.append("relative_slack_lt_0.08")
        flags_by_code["TIGHT_DEADLINE_RISK"] = _make_flag(
            code="TIGHT_DEADLINE_RISK",
            severity="high",
            title="Critical tight delivery deadline",
            description=(
                "Remaining delivery slack is critically tight relative to trip duration or "
                "absolute tolerance (<= 0.5h or < 8% of return duration), creating elevated late-delivery risk."
            ),
            evidence={
                "delivery_deadline_slack_hours": round(slack, 6),
                "estimated_return_duration_hours": round(return_duration, 6),
                "relative_deadline_slack": round(rel_slack, 6),
                "triggered_conditions": reasons,
            },
            threshold={
                "high_if_absolute_slack_hours_lte": TIGHT_DEADLINE_HIGH_ABS_HOURS,
                "high_if_relative_slack_lt": TIGHT_DEADLINE_HIGH_REL_SLACK,
                "medium_if_relative_slack_lt": TIGHT_DEADLINE_MEDIUM_REL_SLACK,
            },
        )
    elif rel_slack < TIGHT_DEADLINE_MEDIUM_REL_SLACK:
        flags_by_code["TIGHT_DEADLINE_RISK"] = _make_flag(
            code="TIGHT_DEADLINE_RISK",
            severity="medium",
            title="Tight delivery deadline",
            description=(
                "Remaining delivery slack is below 15% of the estimated return duration, "
                "leaving limited buffer against corridor delays."
            ),
            evidence={
                "delivery_deadline_slack_hours": round(slack, 6),
                "estimated_return_duration_hours": round(return_duration, 6),
                "relative_deadline_slack": round(rel_slack, 6),
                "triggered_conditions": ["relative_slack_lt_0.15"],
            },
            threshold={
                "high_if_absolute_slack_hours_lte": TIGHT_DEADLINE_HIGH_ABS_HOURS,
                "high_if_relative_slack_lt": TIGHT_DEADLINE_HIGH_REL_SLACK,
                "medium_if_relative_slack_lt": TIGHT_DEADLINE_MEDIUM_REL_SLACK,
            },
        )

    # 3. EXTREME_UTILIZATION_95PLUS
    if max_util >= EXTREME_UTILIZATION_THRESHOLD:
        triggering_dimensions: List[str] = []
        if w_util >= EXTREME_UTILIZATION_THRESHOLD:
            triggering_dimensions.append("weight")
        if v_util >= EXTREME_UTILIZATION_THRESHOLD:
            triggering_dimensions.append("volume")

        dim_label = " and ".join(triggering_dimensions)
        flags_by_code["EXTREME_UTILIZATION_95PLUS"] = _make_flag(
            code="EXTREME_UTILIZATION_95PLUS",
            severity="high",
            title="Extreme capacity utilization (>= 95%)",
            description=(
                f"Vehicle {dim_label} utilization is at or above 95% of maximum capacity, "
                "leaving minimal physical loading margin for packaging or weight variance."
            ),
            evidence={
                "weight_utilization_ratio": round(w_util, 6),
                "volume_utilization_ratio": round(v_util, 6),
                "max_utilization_ratio": round(max_util, 6),
                "triggering_dimensions": triggering_dimensions,
            },
            threshold={
                "max_utilization_ratio_gte": EXTREME_UTILIZATION_THRESHOLD,
            },
        )

    # 4. LONG_IDLE_TURNAROUND
    if turnaround >= LONG_IDLE_TURNAROUND_HIGH_HOURS:
        flags_by_code["LONG_IDLE_TURNAROUND"] = _make_flag(
            code="LONG_IDLE_TURNAROUND",
            severity="high",
            title="Extreme idle turnaround (>= 48 hours)",
            description=(
                "Estimated turnaround wait before return departure is 48 hours or more, "
                "incurring severe fleet holding and scheduling inefficiency."
            ),
            evidence={
                "turnaround_time_hours": round(turnaround, 6),
                "idle_tier": "extreme_48h_plus",
            },
            threshold={
                "medium_if_turnaround_hours_gte": LONG_IDLE_TURNAROUND_MEDIUM_HOURS,
                "high_if_turnaround_hours_gte": LONG_IDLE_TURNAROUND_HIGH_HOURS,
            },
        )
    elif turnaround >= LONG_IDLE_TURNAROUND_MEDIUM_HOURS:
        flags_by_code["LONG_IDLE_TURNAROUND"] = _make_flag(
            code="LONG_IDLE_TURNAROUND",
            severity="medium",
            title="Long idle turnaround (>= 24 hours)",
            description=(
                "Estimated turnaround wait before return departure is between 24 and 48 hours, "
                "creating notable asset idle time at destination."
            ),
            evidence={
                "turnaround_time_hours": round(turnaround, 6),
                "idle_tier": "long_24_to_48h",
            },
            threshold={
                "medium_if_turnaround_hours_gte": LONG_IDLE_TURNAROUND_MEDIUM_HOURS,
                "high_if_turnaround_hours_gte": LONG_IDLE_TURNAROUND_HIGH_HOURS,
            },
        )

    # 5. WEIGHT_VOLUME_IMBALANCE (independent cube-out vs weigh-out asymmetry advisory)
    if imbalance >= WEIGHT_VOLUME_IMBALANCE_THRESHOLD:
        dominant_dimension = "weight_heavy" if w_util > v_util else "volume_heavy"
        flags_by_code["WEIGHT_VOLUME_IMBALANCE"] = _make_flag(
            code="WEIGHT_VOLUME_IMBALANCE",
            severity="medium",
            title="Severe weight-volume utilization imbalance",
            description=(
                f"Weight and volume utilization ratios differ by >= 50 percentage points ({dominant_dimension}), "
                "indicating asymmetric capacity usage that may affect load stability or consolidation."
            ),
            evidence={
                "weight_utilization_ratio": round(w_util, 6),
                "volume_utilization_ratio": round(v_util, 6),
                "utilization_imbalance": round(imbalance, 6),
                "dominant_dimension": dominant_dimension,
            },
            threshold={
                "utilization_imbalance_gte": WEIGHT_VOLUME_IMBALANCE_THRESHOLD,
            },
        )

    ordered_flags = [flags_by_code[code] for code in FLAG_ORDER if code in flags_by_code]
    return {
        "flag_version": FLAG_VERSION,
        "flags": ordered_flags,
        "flag_count": len(ordered_flags),
    }


def evaluate_batch_operational_risk_flags(
    candidates: Sequence[Mapping[str, Any]],
) -> List[Dict[str, Any]]:
    """Evaluate operational risk flags deterministically for a sequence of candidates."""
    return [evaluate_operational_risk_flags(item) for item in candidates]
