import json
import math
import subprocess
import sys
import unittest
from pathlib import Path

AI_ENGINE_ROOT = Path(__file__).resolve().parent.parent
if str(AI_ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_ROOT))

from app.services.feature_engineering_v3b import (  # noqa: E402
    RAW_INPUT_FEATURES_V3B,
    DerivedOpportunityFeaturesV3B,
)
from app.services.operational_risk_flags_v3b import (  # noqa: E402
    FLAG_ORDER,
    FLAG_VERSION,
    REQUIRED_RAW_FEATURES,
    RiskFlagValidationError,
    compute_relative_deadline_slack,
    evaluate_batch_operational_risk_flags,
    evaluate_operational_risk_flags,
)


def make_candidate(**overrides):
    base = {
        "weight_utilization_ratio": 0.68,
        "volume_utilization_ratio": 0.64,
        "turnaround_time_hours": 6.0,
        "pickup_to_departure_buffer_hours": 2.0,
        "estimated_return_duration_hours": 10.0,
        "delivery_deadline_slack_hours": 12.0,
        "has_vehicle_preference": 1,
        "vehicle_inspection_status": "fit",
    }
    base.update(overrides)
    return base


class OperationalRiskFlagsV3BTest(unittest.TestCase):
    def test_contract_matches_v3b_8_features_and_relative_slack_definition(self) -> None:
        self.assertEqual(list(REQUIRED_RAW_FEATURES), RAW_INPUT_FEATURES_V3B)
        # Must match DerivedOpportunityFeaturesV3B safe denominator max(dur, 1.0)
        import pandas as pd

        for dur, slack in [(0.4, 0.2), (1.0, 0.5), (24.0, 3.0)]:
            row = make_candidate(
                estimated_return_duration_hours=dur,
                delivery_deadline_slack_hours=slack,
            )
            fe_out = DerivedOpportunityFeaturesV3B().transform(pd.DataFrame([row]))
            self.assertAlmostEqual(
                compute_relative_deadline_slack(slack, dur),
                float(fe_out.loc[0, "relative_deadline_slack"]),
                places=8,
            )

    def test_ordinary_no_risk_and_unknown_inspection(self) -> None:
        res_fit = evaluate_operational_risk_flags(make_candidate())
        self.assertEqual(res_fit["flag_version"], FLAG_VERSION)
        self.assertEqual(res_fit["flag_count"], 0)
        self.assertEqual(res_fit["flags"], [])

        # 'unknown' inspection status is valid and does not trigger needs_attention
        res_unknown = evaluate_operational_risk_flags(
            make_candidate(vehicle_inspection_status="unknown")
        )
        self.assertEqual(res_unknown["flag_count"], 0)
        self.assertEqual(res_unknown["flags"], [])

    def test_tight_deadline_risk_exact_boundaries(self) -> None:
        # Exactly 0.50h abs slack -> high
        r_abs_50 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=2.0, delivery_deadline_slack_hours=0.50)
        )
        self.assertEqual(r_abs_50["flag_count"], 1)
        f = r_abs_50["flags"][0]
        self.assertEqual(f["code"], "TIGHT_DEADLINE_RISK")
        self.assertEqual(f["severity"], "high")
        self.assertIn("absolute_slack_lte_0.5h", f["evidence"]["triggered_conditions"])

        # Just above 0.50h on short trip (rel=0.51/2.0=0.255 >= 0.15) -> NO flag
        r_abs_51 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=2.0, delivery_deadline_slack_hours=0.51)
        )
        self.assertEqual(r_abs_51["flag_count"], 0)

        # rel_slack = 0.079 (< 0.08) -> high even when abs slack > 0.5h
        r_rel_079 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=10.0, delivery_deadline_slack_hours=0.79)
        )
        self.assertEqual(r_rel_079["flags"][0]["severity"], "high")
        self.assertEqual(r_rel_079["flags"][0]["evidence"]["triggered_conditions"], ["relative_slack_lt_0.08"])

        # rel_slack = 0.080 (exact boundary) -> medium (< 0.15, not < 0.08)
        r_rel_080 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=10.0, delivery_deadline_slack_hours=0.80)
        )
        self.assertEqual(r_rel_080["flags"][0]["severity"], "medium")

        # rel_slack = 0.149 -> medium
        r_rel_149 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=10.0, delivery_deadline_slack_hours=1.49)
        )
        self.assertEqual(r_rel_149["flags"][0]["severity"], "medium")

        # rel_slack = 0.150 (exact upper boundary) -> NO flag
        r_rel_150 = evaluate_operational_risk_flags(
            make_candidate(estimated_return_duration_hours=10.0, delivery_deadline_slack_hours=1.50)
        )
        self.assertEqual(r_rel_150["flag_count"], 0)

    def test_inspection_needs_attention_and_compound_severity(self) -> None:
        # Standalone ordinary trip (<20h, <0.85 fill) -> medium warning
        r_med = evaluate_operational_risk_flags(
            make_candidate(vehicle_inspection_status="needs_attention")
        )
        self.assertEqual(r_med["flag_count"], 1)
        self.assertEqual(r_med["flags"][0]["code"], "INSPECTION_NEEDS_ATTENTION")
        self.assertEqual(r_med["flags"][0]["severity"], "medium")
        self.assertFalse(r_med["flags"][0]["evidence"]["compound_escalation_triggered"])

        # Long duration boundary 19.99 vs 20.0 -> medium vs high
        r_dur_below = evaluate_operational_risk_flags(
            make_candidate(
                vehicle_inspection_status="needs_attention",
                estimated_return_duration_hours=19.99,
            )
        )
        self.assertEqual(r_dur_below["flags"][0]["severity"], "medium")

        r_dur_at = evaluate_operational_risk_flags(
            make_candidate(
                vehicle_inspection_status="needs_attention",
                estimated_return_duration_hours=20.0,
            )
        )
        self.assertEqual(r_dur_at["flags"][0]["severity"], "high")
        self.assertTrue(r_dur_at["flags"][0]["evidence"]["compound_escalation_triggered"])

        # High utilization boundary 0.849 vs 0.85 -> medium vs high
        r_util_below = evaluate_operational_risk_flags(
            make_candidate(
                vehicle_inspection_status="needs_attention",
                weight_utilization_ratio=0.849,
                volume_utilization_ratio=0.70,
            )
        )
        self.assertEqual(r_util_below["flags"][0]["severity"], "medium")

        r_util_at = evaluate_operational_risk_flags(
            make_candidate(
                vehicle_inspection_status="needs_attention",
                weight_utilization_ratio=0.85,
                volume_utilization_ratio=0.70,
            )
        )
        self.assertEqual(r_util_at["flags"][0]["severity"], "high")

    def test_long_idle_turnaround_boundaries(self) -> None:
        self.assertEqual(
            evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=23.99))["flag_count"],
            0,
        )
        r_24 = evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=24.0))
        self.assertEqual(r_24["flags"][0]["code"], "LONG_IDLE_TURNAROUND")
        self.assertEqual(r_24["flags"][0]["severity"], "medium")

        r_47 = evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=47.99))
        self.assertEqual(r_47["flags"][0]["severity"], "medium")

        r_48 = evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=48.0))
        self.assertEqual(r_48["flags"][0]["severity"], "high")

    def test_extreme_utilization_95plus_does_not_average_and_reports_dimensions(self) -> None:
        # Just below 0.95 -> no extreme utilization flag
        r_below = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.9499, volume_utilization_ratio=0.9499)
        )
        self.assertEqual(r_below["flag_count"], 0)

        # Weight 0.96, volume 0.60 (mean=0.78 < 0.95) -> MUST still trigger on weight
        r_weight = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.96, volume_utilization_ratio=0.60)
        )
        codes_w = [f["code"] for f in r_weight["flags"]]
        self.assertEqual(codes_w, ["EXTREME_UTILIZATION_95PLUS"])
        self.assertEqual(r_weight["flags"][0]["evidence"]["triggering_dimensions"], ["weight"])
        self.assertIn("weight", r_weight["flags"][0]["description"])

        # Volume 0.95 exact boundary -> triggers on volume
        r_vol = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.60, volume_utilization_ratio=0.95)
        )
        self.assertEqual(r_vol["flags"][0]["evidence"]["triggering_dimensions"], ["volume"])

        # Both >= 0.95 -> triggers on both
        r_both = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.97, volume_utilization_ratio=0.96)
        )
        self.assertEqual(r_both["flags"][0]["evidence"]["triggering_dimensions"], ["weight", "volume"])

    def test_weight_volume_imbalance_boundaries(self) -> None:
        self.assertEqual(
            evaluate_operational_risk_flags(
                make_candidate(weight_utilization_ratio=0.70, volume_utilization_ratio=0.2001)
            )["flag_count"],
            0,
        )
        r_imb_w = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.75, volume_utilization_ratio=0.25)
        )
        self.assertEqual(r_imb_w["flag_count"], 1)
        self.assertEqual(r_imb_w["flags"][0]["code"], "WEIGHT_VOLUME_IMBALANCE")
        self.assertEqual(r_imb_w["flags"][0]["severity"], "medium")
        self.assertEqual(r_imb_w["flags"][0]["evidence"]["dominant_dimension"], "weight_heavy")

        r_imb_v = evaluate_operational_risk_flags(
            make_candidate(weight_utilization_ratio=0.20, volume_utilization_ratio=0.80)
        )
        self.assertEqual(r_imb_v["flags"][0]["evidence"]["dominant_dimension"], "volume_heavy")

    def test_required_counterfactual_and_multiple_risk_scenarios(self) -> None:
        # Mandatory counterfactual: 97% weight + 96% volume + needs_attention -> BOTH emitted cleanly
        cf_97_na = evaluate_operational_risk_flags(
            make_candidate(
                weight_utilization_ratio=0.97,
                volume_utilization_ratio=0.96,
                turnaround_time_hours=6.0,
                pickup_to_departure_buffer_hours=2.0,
                estimated_return_duration_hours=10.0,
                delivery_deadline_slack_hours=12.0,
                vehicle_inspection_status="needs_attention",
            )
        )
        codes_cf = [f["code"] for f in cf_97_na["flags"]]
        self.assertEqual(codes_cf, ["INSPECTION_NEEDS_ATTENTION", "EXTREME_UTILIZATION_95PLUS"])
        self.assertTrue(all(f["severity"] == "high" for f in cf_97_na["flags"]))

        # Tight deadline + long turnaround
        res_td_lt = evaluate_operational_risk_flags(
            make_candidate(turnaround_time_hours=50.0, delivery_deadline_slack_hours=0.4)
        )
        self.assertEqual(
            [f["code"] for f in res_td_lt["flags"]],
            ["TIGHT_DEADLINE_RISK", "LONG_IDLE_TURNAROUND"],
        )

        # Tight deadline + severe utilization
        res_td_su = evaluate_operational_risk_flags(
            make_candidate(
                weight_utilization_ratio=0.98,
                volume_utilization_ratio=0.95,
                delivery_deadline_slack_hours=0.2,
            )
        )
        self.assertEqual(
            [f["code"] for f in res_td_su["flags"]],
            ["TIGHT_DEADLINE_RISK", "EXTREME_UTILIZATION_95PLUS"],
        )

        # Severe weight-volume imbalance + tight deadline
        res_imb_td = evaluate_operational_risk_flags(
            make_candidate(
                weight_utilization_ratio=0.90,
                volume_utilization_ratio=0.15,
                delivery_deadline_slack_hours=0.5,
            )
        )
        self.assertEqual(
            [f["code"] for f in res_imb_td["flags"]],
            ["TIGHT_DEADLINE_RISK", "WEIGHT_VOLUME_IMBALANCE"],
        )

        # All 5 major risks combined -> exact canonical order, zero suppression
        res_all = evaluate_operational_risk_flags(
            make_candidate(
                weight_utilization_ratio=0.98,
                volume_utilization_ratio=0.10,
                turnaround_time_hours=60.0,
                estimated_return_duration_hours=25.0,
                delivery_deadline_slack_hours=0.3,
                vehicle_inspection_status="needs_attention",
            )
        )
        self.assertEqual(res_all["flag_count"], 5)
        self.assertEqual([f["code"] for f in res_all["flags"]], list(FLAG_ORDER))
        self.assertEqual(
            [f["severity"] for f in res_all["flags"]],
            ["high", "high", "high", "high", "medium"],
        )

    def test_determinism_json_serialization_and_batch_order(self) -> None:
        cand = make_candidate(
            weight_utilization_ratio=0.96,
            volume_utilization_ratio=0.20,
            turnaround_time_hours=30.0,
            delivery_deadline_slack_hours=1.0,
            vehicle_inspection_status="needs_attention",
        )
        # Reversed key insertion order must yield byte-identical serialized JSON
        reversed_cand = {k: cand[k] for k in reversed(list(cand.keys()))}
        out1 = evaluate_operational_risk_flags(cand)
        out2 = evaluate_operational_risk_flags(reversed_cand)
        s1 = json.dumps(out1, sort_keys=True)
        s2 = json.dumps(out2, sort_keys=True)
        self.assertEqual(s1, s2)
        self.assertEqual(json.loads(s1), out1)

        batch = evaluate_batch_operational_risk_flags([make_candidate(), cand])
        self.assertEqual(len(batch), 2)
        self.assertEqual(batch[0]["flag_count"], 0)
        self.assertEqual(batch[1]["flag_count"], 5)

    def test_validation_rejects_invalid_missing_nan_inf_negative_and_out_of_range(self) -> None:
        # Non-mapping
        with self.assertRaises(RiskFlagValidationError):
            evaluate_operational_risk_flags(["not", "a", "dict"])  # type: ignore[arg-type]

        # Missing fields
        for key in REQUIRED_RAW_FEATURES:
            incomplete = make_candidate()
            del incomplete[key]
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(incomplete)

        # NaN and Infinity
        for bad_num in (float("nan"), float("inf"), float("-inf"), True, "0.5"):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=bad_num))

        # Invalid negative durations & non-positive return duration
        for bad_dur in (-0.1, -5.0):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(turnaround_time_hours=bad_dur))
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(pickup_to_departure_buffer_hours=bad_dur))
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(delivery_deadline_slack_hours=bad_dur))
        for bad_ret in (0.0, -2.0):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(estimated_return_duration_hours=bad_ret))

        # Utilization outside [0, 1]
        for bad_u in (-0.01, 1.0001):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(weight_utilization_ratio=bad_u))
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(volume_utilization_ratio=bad_u))

        # Invalid inspection categories (including not_roadworthy which Express filters earlier)
        for bad_insp in ("", "   ", "not_roadworthy", "bogus_status", None, 123):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(vehicle_inspection_status=bad_insp))

        # Invalid vehicle preference
        for bad_pref in (-1, 2, True, "1"):
            with self.assertRaises(RiskFlagValidationError):
                evaluate_operational_risk_flags(make_candidate(has_vehicle_preference=bad_pref))

    def test_module_has_zero_sklearn_or_joblib_dependency(self) -> None:
        proc = subprocess.run(
            [
                sys.executable,
                "-c",
                "import sys; from app.services.operational_risk_flags_v3b import evaluate_operational_risk_flags; "
                "assert 'sklearn' not in sys.modules and 'joblib' not in sys.modules",
            ],
            cwd=str(AI_ENGINE_ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertEqual(proc.returncode, 0)


if __name__ == "__main__":
    unittest.main()
