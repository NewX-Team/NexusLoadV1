import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatCapacityPercent,
  formatHoursHuman,
  formatInspectionStatusHuman,
  formatRecommendationStatusHuman,
  formatSuitabilityScore100,
  humanizeOperationalRiskFlag,
} from "../lib/backhaul/humanize";

describe("Nexus Load Backhaul Humanization Helpers", () => {
  it("converts 0-1 AI scores to 0-100 scale with Indonesian decimal comma and no % symbol", () => {
    assert.equal(formatSuitabilityScore100(0.9595), "96,0");
    assert.equal(formatSuitabilityScore100(0.2236), "22,4");
    assert.equal(formatSuitabilityScore100(0.0001), "0,0");
    assert.equal(formatSuitabilityScore100(1), "100,0");
    assert.equal(formatSuitabilityScore100(null), "-");
  });

  it("formats physical capacity utilization ratios cleanly as percentages", () => {
    assert.equal(formatCapacityPercent(0.3333), "33,3%");
    assert.equal(formatCapacityPercent(0.6), "60%");
    assert.equal(formatCapacityPercent(0.85), "85%");
    assert.equal(formatCapacityPercent(0.97), "97%");
  });

  it("formats duration hours in plain Indonesian", () => {
    assert.equal(formatHoursHuman(5), "5 jam");
    assert.equal(formatHoursHuman(14.0), "14 jam");
    assert.equal(formatHoursHuman(0.25), "0,3 jam");
    assert.equal(formatHoursHuman(null), "-");
  });

  it("maps vehicle inspection and recommendation statuses to natural user labels", () => {
    assert.equal(formatInspectionStatusHuman("unknown").label, "Belum diinspeksi");
    assert.equal(formatInspectionStatusHuman("fit").label, "Layak jalan");
    assert.equal(
      formatInspectionStatusHuman("needs_attention").label,
      "Perlu perhatian"
    );
    assert.equal(
      formatInspectionStatusHuman("not_roadworthy").label,
      "Tidak layak jalan"
    );

    assert.equal(formatRecommendationStatusHuman("suggested"), "Disarankan");
    assert.equal(formatRecommendationStatusHuman("viewed"), "Sudah dilihat");
    assert.equal(formatRecommendationStatusHuman("accepted"), "Tertarik");
    assert.equal(formatRecommendationStatusHuman("dismissed"), "Diabaikan");
    assert.equal(formatRecommendationStatusHuman("expired"), "Kedaluwarsa");
  });

  it("humanizes INSPECTION_NEEDS_ATTENTION evidence and thresholds without raw snake_case", () => {
    const res = humanizeOperationalRiskFlag({
      code: "INSPECTION_NEEDS_ATTENTION",
      severity: "medium",
      title: "Vehicle inspection needs attention",
      description: "Raw backend description",
      evidence: {
        vehicle_inspection_status: "needs_attention",
        estimated_return_duration_hours: 5,
        max_utilization_ratio: 0.3333,
        compound_escalation_triggered: false,
      },
      threshold: {
        status_trigger: "needs_attention",
        high_severity_if_return_duration_hours_gte: 20,
        high_severity_if_max_utilization_gte: 0.85,
      },
      flag_version: "1.0.0",
    });

    assert.equal(res.severityLabel, "Perlu perhatian");
    assert.equal(res.title, "Kondisi kendaraan memerlukan perhatian");
    assert.ok(res.note?.includes("masih memenuhi syarat operasional"));
    assert.ok(res.evidenceItems.includes("Penggunaan kapasitas tertinggi: 33,3%."));
    assert.ok(res.evidenceItems.includes("Status inspeksi kendaraan: Perlu perhatian."));
    assert.ok(
      res.thresholdItems.includes("Jika penggunaan kapasitas mencapai minimal 85%.")
    );
    assert.ok(
      res.thresholdItems.includes("Jika perkiraan durasi perjalanan mencapai minimal 20 jam.")
    );
  });

  it("humanizes all remaining V3B deterministic flags with accurate thresholds", () => {
    const tight = humanizeOperationalRiskFlag({
      code: "TIGHT_DEADLINE_RISK",
      severity: "high",
      title: "Critical tight delivery deadline",
      description: "Raw",
      evidence: {
        delivery_deadline_slack_hours: 0.25,
        estimated_return_duration_hours: 8,
        relative_deadline_slack: 0.03125,
      },
      threshold: {
        high_if_absolute_slack_hours_lte: 0.5,
        high_if_relative_slack_lt: 0.08,
        medium_if_relative_slack_lt: 0.15,
      },
      flag_version: "1.0.0",
    });
    assert.equal(tight.severityLabel, "Prioritas tinggi");
    assert.equal(tight.title, "Waktu pengiriman sangat ketat");

    const util = humanizeOperationalRiskFlag({
      code: "EXTREME_UTILIZATION_95PLUS",
      severity: "high",
      title: "Extreme capacity utilization",
      description: "Raw",
      evidence: {
        weight_utilization_ratio: 0.97,
        volume_utilization_ratio: 0.45,
        max_utilization_ratio: 0.97,
      },
      threshold: { max_utilization_ratio_gte: 0.95 },
      flag_version: "1.0.0",
    });
    assert.equal(util.title, "Kapasitas kendaraan hampir penuh");

    const idle = humanizeOperationalRiskFlag({
      code: "LONG_IDLE_TURNAROUND",
      severity: "high",
      title: "Extreme idle turnaround",
      description: "Raw",
      evidence: { turnaround_time_hours: 48 },
      threshold: {
        medium_if_turnaround_hours_gte: 24,
        high_if_turnaround_hours_gte: 48,
      },
      flag_version: "1.0.0",
    });
    assert.equal(idle.title, "Waktu tunggu perjalanan sangat lama");

    const imbalance = humanizeOperationalRiskFlag({
      code: "WEIGHT_VOLUME_IMBALANCE",
      severity: "medium",
      title: "Severe weight-volume utilization imbalance",
      description: "Raw",
      evidence: {
        weight_utilization_ratio: 0.97,
        volume_utilization_ratio: 0.45,
        utilization_imbalance: 0.52,
      },
      threshold: { utilization_imbalance_gte: 0.5 },
      flag_version: "1.0.0",
    });
    assert.equal(imbalance.title, "Penggunaan kapasitas tidak seimbang");
  });
});
