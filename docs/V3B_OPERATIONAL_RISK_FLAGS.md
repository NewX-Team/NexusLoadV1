# Nexus Load V3B — Deterministic Operational Risk Flags (`flag_version: "1.0.0"`)

## 1. Purpose & Design Principles

`ai-engine/app/services/operational_risk_flags_v3b.py` implements an isolated, deterministic operational risk-assessment layer for **Nexus Opportunity Engine V3B** (`model_version: "3.1.0"`).

Key guarantees:
1. **Score-independent**: Flags are derived strictly from the validated 8 raw candidate features and never depend on, modify, or suppress the ML `opportunity_suitability_score`.
2. **ML-library-independent**: Zero runtime dependency on `scikit-learn`, `joblib`, `numpy`, or `pandas` (pure Python standard library).
3. **Non-blocking & non-suppressing**: Every triggered flag is emitted independently in a fixed canonical order (`FLAG_ORDER`). Emitting a warning never silently rejects an operationally eligible opportunity, and no combined risk probability is computed.
4. **Contract-aligned**: Evaluates the exact 8 external Express/FastAPI raw features (`RAW_INPUT_FEATURES_V3B`), matching `DerivedOpportunityFeaturesV3B` and `generate_synthetic_dataset_v3b.py`.

---

## 2. Input Contract & Validation

Required fields (`REQUIRED_RAW_FEATURES`):
- `weight_utilization_ratio` (`float` in `[0.0, 1.0]`, finite)
- `volume_utilization_ratio` (`float` in `[0.0, 1.0]`, finite)
- `turnaround_time_hours` (`float >= 0.0`, finite)
- `pickup_to_departure_buffer_hours` (`float >= 0.0`, finite)
- `estimated_return_duration_hours` (`float > 0.0`, finite)
- `delivery_deadline_slack_hours` (`float >= 0.0`, finite)
- `has_vehicle_preference` (`int` `0` or `1`, boolean rejected)
- `vehicle_inspection_status` (`str`, case-normalized, must be one of `fit`, `unknown`, `needs_attention`)

### `relative_deadline_slack` Definition
Identical to `ai-engine/app/services/feature_engineering_v3b.py` and `ai-engine/scripts/generate_synthetic_dataset_v3b.py`:

```python
relative_deadline_slack = delivery_deadline_slack_hours / max(estimated_return_duration_hours, 1.0)
```

### Distinction Between `needs_attention` and `not_roadworthy`
In Express (`backend/src/services/backhaulOpportunityService.js`), vehicles with `inspection_status === "not_roadworthy"` are hard-rejected during candidate eligibility filtering before AI scoring, whereas `needs_attention`, `unknown`, and `fit` remain eligible. Consequently:
- `not_roadworthy` is rejected by `validate_candidate_features()` with a clear validation error reminding callers that it belongs to pre-scoring eligibility rejection.
- `unknown` is accepted as valid and does **not** trigger `INSPECTION_NEEDS_ATTENTION`.
- `needs_attention` passes validation and triggers the `INSPECTION_NEEDS_ATTENTION` operational warning flag.

---

## 3. Implemented Flags & Exact Thresholds

Flags are emitted strictly in canonical `FLAG_ORDER`:

### 1. `INSPECTION_NEEDS_ATTENTION`
- **Trigger**: `vehicle_inspection_status == "needs_attention"`
- **Severity**:
  - `"high"` if `estimated_return_duration_hours >= 20.0` OR `max(weight_utilization_ratio, volume_utilization_ratio) >= 0.85`
  - `"medium"` otherwise
- **Rationale**: Mirrors the V3B label interaction terms (`needs_attention_long_trip_20h_penalty`, `needs_attention_high_util_85_penalty`) and the `needs_attn_and_long_or_heavy` test slice (`empirical positive rate = 16.84%` vs `28.9%` overall `insp_needs_attention`). Keeps the vehicle eligible while surfacing maintenance risk clearly, especially for the post-refit edge case (`97%` fill + `needs_attention`, score `0.303868`).

### 2. `TIGHT_DEADLINE_RISK`
- **Severity & Boundaries**:
  - `"high"` if `delivery_deadline_slack_hours <= 0.5` OR `relative_deadline_slack < 0.08`
  - `"medium"` elif `relative_deadline_slack < 0.15`
  - Not emitted when `delivery_deadline_slack_hours > 0.5` AND `relative_deadline_slack >= 0.15`
- **Rationale**: Directly matches the V3B dataset cliff zones (`slack_0_to_0_5h`, `rel_slack_below_0_08`, and `rel_slack_below_0_15` / `long_trip_tight_rel_penalty`), plus the empirical `very_tight_slack_0_5h` test slice (`positive_rate = 4.19%`, `MCE = 0.2578`). Ensuring independent high/medium flags protects users even where ML tail calibration exhibits slight optimistic bias (`+2.97%` mean bias in `slack < 0.5h`).

### 3. `EXTREME_UTILIZATION_95PLUS`
- **Trigger**: `max(weight_utilization_ratio, volume_utilization_ratio) >= 0.95`
- **Severity**: `"high"`
- **Constraint**: Never averages weight and volume ratios; identifies exact triggering dimension(s) in `evidence.triggering_dimensions` (`["weight"]`, `["volume"]`, or `["weight", "volume"]`) and `description`.
- **Rationale**: Aligns with Express overload boundary (`<= 1.00`), the V3B `near_full_max_threshold` (`0.94`+) physical margin squeeze, and the `near_full_95` test slice (`n=432`, `MCE=0.1420`).

### 4. `LONG_IDLE_TURNAROUND`
- **Severity & Boundaries**:
  - `"high"` if `turnaround_time_hours >= 48.0`
  - `"medium"` elif `turnaround_time_hours >= 24.0`
  - Not emitted when `turnaround_time_hours < 24.0`
- **Rationale**: V3B expanded turnaround coverage from `36h` to `72h` with strengthened decay past `24h` (`idle_above_24_extra_slope = -0.060` in addition to `-0.075` above `12h`). In `opportunity_eligible_v3b.csv`, the `24–72h` turnaround bin has a `11.20%` positive rate, and waiting `>= 48h` (2+ full days idle) approaches extreme holding inefficiency (`TrueL < 0.10`). Two tiers distinguish 1–2 day staging (`medium`) from 2–3 day extreme asset idle (`high`).

### 5. `WEIGHT_VOLUME_IMBALANCE` *(Evaluated & Implemented)*
- **Trigger**: `abs(weight_utilization_ratio - volume_utilization_ratio) >= 0.50`
- **Severity**: `"medium"`
- **Evidence**: Records `utilization_imbalance` and `dominant_dimension` (`"weight_heavy"` or `"volume_heavy"`).
- **Justification**: Empirical inspection of `opportunity_eligible_v3b.csv` shows `2,581` severe-imbalance (`>= 0.50`) rows (`overall pos_rate = 31.11%`; Test slice `severe_imbalance_50`: `n = 354`, `pos_rate = 28.81%`, `MCE = 0.1133`), and **`811` rows (`31.42%`) occur without triggering any of the other four flags** (for example `w=0.90, v=0.15` sits below `0.95` max fill). Surfacing severe weigh-out vs cube-out asymmetry provides non-redundant load-planning advice without mislabeling standalone cases as high-risk failures.

---

## 4. JSON Output Contract & Example

```json
{
  "flag_version": "1.0.0",
  "flags": [
    {
      "code": "INSPECTION_NEEDS_ATTENTION",
      "severity": "high",
      "title": "Vehicle inspection needs attention",
      "description": "Assigned vehicle inspection status is 'needs_attention'. The vehicle remains operationally eligible (unlike 'not_roadworthy'), but maintenance verification is advised before dispatch, especially given the long return duration or high utilization.",
      "evidence": {
        "vehicle_inspection_status": "needs_attention",
        "estimated_return_duration_hours": 10.0,
        "max_utilization_ratio": 0.97,
        "compound_escalation_triggered": true
      },
      "threshold": {
        "status_trigger": "needs_attention",
        "high_severity_if_return_duration_hours_gte": 20.0,
        "high_severity_if_max_utilization_gte": 0.85
      },
      "flag_version": "1.0.0"
    },
    {
      "code": "EXTREME_UTILIZATION_95PLUS",
      "severity": "high",
      "title": "Extreme capacity utilization (>= 95%)",
      "description": "Vehicle weight and volume utilization is at or above 95% of maximum capacity, leaving minimal physical loading margin for packaging or weight variance.",
      "evidence": {
        "weight_utilization_ratio": 0.97,
        "volume_utilization_ratio": 0.96,
        "max_utilization_ratio": 0.97,
        "triggering_dimensions": ["weight", "volume"]
      },
      "threshold": {
        "max_utilization_ratio_gte": 0.95
      },
      "flag_version": "1.0.0"
    }
  ],
  "flag_count": 2
}
```
