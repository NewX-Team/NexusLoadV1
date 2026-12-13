import type {
  BackhaulRecommendationItem,
  BackhaulRecommendationStatus,
  OperationalRiskFlag,
  OperationalRiskSeverity,
} from "../api/backhaul";
import type { VehicleInspectionStatus } from "../api/vehicles";

/**
 * Format angka desimal sesuai lokal Indonesia (koma sebagai pemisah desimal).
 */
export function formatIndonesianNumber(
  value: number,
  fractionDigits = 1
): string {
  if (!Number.isFinite(value)) return "-";
  return value.toLocaleString("id-ID", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

/**
 * Mengonversi skor model rentang 0-1 ke skala 0-100 dengan 1 angka desimal (tanpa simbol persen).
 * Contoh: 0.9595 -> "96,0", 0.2236 -> "22,4".
 */
export function formatSuitabilityScore100(score?: number | null): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "-";
  const scaled = Math.max(0, Math.min(100, score * 100));
  return formatIndonesianNumber(scaled, 1);
}

/**
 * Format nilai durasi jam ke bahasa Indonesia yang mudah dibaca (misal: "5 jam" atau "14,5 jam").
 */
export function formatHoursHuman(hours?: number | null): string {
  if (typeof hours !== "number" || !Number.isFinite(hours)) return "-";
  const rounded = Math.round(hours * 10) / 10;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.001;
  return `${formatIndonesianNumber(rounded, isWhole ? 0 : 1)} jam`;
}

/**
 * Mengonversi rasio utilisasi kapasitas (0-1) menjadi persentase penggunaan kapasitas aktual.
 * Ini hanya digunakan untuk rasio kapasitas fisik (berat/volume), BUKAN skor AI.
 */
export function formatCapacityPercent(ratio?: number | null): string {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "-";
  const pct = ratio * 100;
  const isWhole = Math.abs(pct - Math.round(pct)) < 0.05;
  return `${formatIndonesianNumber(pct, isWhole ? 0 : 1)}%`;
}

export function formatInspectionStatusHuman(
  status?: VehicleInspectionStatus | string | null
): { label: string; helper: string } {
  const normalized = String(status || "unknown").toLowerCase();
  switch (normalized) {
    case "fit":
      return {
        label: "Layak jalan",
        helper: "Hasil inspeksi terakhir menyatakan kendaraan layak beroperasi.",
      };
    case "needs_attention":
      return {
        label: "Perlu perhatian",
        helper:
          "Catatan inspeksi terakhir menunjukkan kendaraan membutuhkan pemeriksaan atau perawatan lanjutan.",
      };
    case "not_roadworthy":
      return {
        label: "Tidak layak jalan",
        helper:
          "Kendaraan berstatus tidak layak jalan dan tidak dapat dipasangkan untuk peluang muatan balik.",
      };
    case "unknown":
    default:
      return {
        label: "Belum diinspeksi",
        helper:
          "Belum ada catatan inspeksi resmi pada kendaraan ini.",
      };
  }
}

export function formatRecommendationStatusHuman(
  status: BackhaulRecommendationStatus | string
): string {
  switch (status) {
    case "suggested":
      return "Disarankan";
    case "viewed":
      return "Sudah dilihat";
    case "accepted":
      return "Tertarik";
    case "dismissed":
      return "Diabaikan";
    case "expired":
      return "Kedaluwarsa";
    default:
      return String(status);
  }
}

export function formatTargetSemanticsHuman(
  targetSemantics?: string | null,
  datasetType?: string | null
): string {
  if (targetSemantics === "simulated_operational_suitability") {
    return "Penilaian kecocokan operasional (dilatih dari data simulasi)";
  }
  if (datasetType === "synthetic") {
    return "Penilaian kecocokan peluang (dilatih dari data simulasi)";
  }
  return "Penilaian kecocokan operasional";
}

export function formatSeverityHuman(severity: OperationalRiskSeverity): {
  label: string;
  tier: "high" | "medium" | "low";
} {
  const normalized = String(severity || "").toLowerCase();
  if (normalized === "critical" || normalized === "high") {
    return { label: "Prioritas tinggi", tier: "high" };
  }
  if (normalized === "medium") {
    return { label: "Perlu perhatian", tier: "medium" };
  }
  return { label: "Catatan", tier: "low" };
}

export interface HumanizedRiskFlag {
  code: string;
  severityLabel: string;
  severityTier: "high" | "medium" | "low";
  title: string;
  description: string;
  note?: string;
  evidenceItems: string[];
  thresholdItems: string[];
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

const RAW_FIELD_LABELS: Record<string, string> = {
  weight_utilization_ratio: "Penggunaan kapasitas berat",
  volume_utilization_ratio: "Penggunaan kapasitas volume",
  turnaround_time_hours: "Waktu persiapan perjalanan balik",
  pickup_to_departure_buffer_hours: "Jeda waktu sebelum keberangkatan",
  estimated_return_duration_hours: "Perkiraan durasi perjalanan balik",
  delivery_deadline_slack_hours: "Sisa waktu sebelum batas pengiriman",
  has_vehicle_preference: "Kebutuhan jenis kendaraan",
  vehicle_inspection_status: "Kondisi hasil inspeksi kendaraan",
  max_utilization_ratio: "Penggunaan kapasitas tertinggi",
  relative_deadline_slack: "Rasio sisa waktu terhadap durasi perjalanan",
  utilization_imbalance: "Selisih penggunaan berat dan volume",
};

export function getHumanFieldLabel(key: string): string {
  return RAW_FIELD_LABELS[key] ?? key;
}

/**
 * Menerjemahkan flag risiko deterministik V3B menjadi bahasa operasional Indonesia
 * yang setia pada threshold dan bukti aktual dari evaluator backend/AI Engine.
 */
export function humanizeOperationalRiskFlag(
  flag: OperationalRiskFlag
): HumanizedRiskFlag {
  const sev = formatSeverityHuman(flag.severity);
  const ev = flag.evidence || {};
  const th = flag.threshold || {};

  switch (flag.code) {
    case "INSPECTION_NEEDS_ATTENTION": {
      const returnHours = asFiniteNumber(ev.estimated_return_duration_hours);
      const maxUtil = asFiniteNumber(ev.max_utilization_ratio);
      const compoundTriggered = ev.compound_escalation_triggered === true;
      const thDuration = asFiniteNumber(
        th.high_severity_if_return_duration_hours_gte
      );
      const thUtil = asFiniteNumber(th.high_severity_if_max_utilization_gte);

      const evidenceItems: string[] = [
        `Status inspeksi kendaraan: ${formatInspectionStatusHuman(
          typeof ev.vehicle_inspection_status === "string"
            ? ev.vehicle_inspection_status
            : "needs_attention"
        ).label}.`,
      ];
      if (maxUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas tertinggi: ${formatCapacityPercent(maxUtil)}.`
        );
      }
      if (returnHours !== null) {
        evidenceItems.push(
          `Perkiraan durasi perjalanan yang digunakan dalam penilaian: ${formatHoursHuman(
            returnHours
          )}.`
        );
      }

      const thresholdItems: string[] = [];
      if (thUtil !== null) {
        thresholdItems.push(
          `Jika penggunaan kapasitas mencapai minimal ${formatCapacityPercent(
            thUtil
          )}.`
        );
      }
      if (thDuration !== null) {
        thresholdItems.push(
          `Jika perkiraan durasi perjalanan mencapai minimal ${formatHoursHuman(
            thDuration
          )}.`
        );
      }

      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title: "Kondisi kendaraan memerlukan perhatian",
        description: compoundTriggered
          ? "Catatan inspeksi terakhir menunjukkan kendaraan membutuhkan pemeriksaan atau perawatan lanjutan, dengan tingkat prioritas lebih tinggi karena durasi perjalanan panjang atau penggunaan kapasitas besar."
          : "Catatan inspeksi terakhir menunjukkan bahwa kendaraan membutuhkan pemeriksaan atau perawatan lanjutan.",
        note: "Kendaraan masih memenuhi syarat operasional, tetapi kondisi kendaraan perlu diperhatikan sebelum digunakan.",
        evidenceItems,
        thresholdItems,
      };
    }

    case "TIGHT_DEADLINE_RISK": {
      const slackHours = asFiniteNumber(ev.delivery_deadline_slack_hours);
      const returnHours = asFiniteNumber(ev.estimated_return_duration_hours);
      const relSlack = asFiniteNumber(ev.relative_deadline_slack);
      const thAbs = asFiniteNumber(th.high_if_absolute_slack_hours_lte);
      const thHighRel = asFiniteNumber(th.high_if_relative_slack_lt);
      const thMedRel = asFiniteNumber(th.medium_if_relative_slack_lt);

      const evidenceItems: string[] = [];
      if (slackHours !== null) {
        evidenceItems.push(
          `Sisa waktu sebelum batas pengiriman: ${formatHoursHuman(slackHours)}.`
        );
      }
      if (returnHours !== null) {
        evidenceItems.push(
          `Perkiraan durasi perjalanan balik yang digunakan: ${formatHoursHuman(
            returnHours
          )}.`
        );
      }
      if (relSlack !== null) {
        evidenceItems.push(
          `Cadangan waktu dibanding durasi perjalanan: ${formatCapacityPercent(
            relSlack
          )}.`
        );
      }

      const thresholdItems: string[] = [];
      if (thMedRel !== null) {
        thresholdItems.push(
          `Status perlu perhatian: cadangan waktu kurang dari ${formatCapacityPercent(
            thMedRel
          )} durasi perjalanan.`
        );
      }
      if (thAbs !== null && thHighRel !== null) {
        thresholdItems.push(
          `Prioritas tinggi: sisa waktu paling lama ${formatHoursHuman(
            thAbs
          )} atau kurang dari ${formatCapacityPercent(
            thHighRel
          )} durasi perjalanan.`
        );
      }

      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title:
          sev.tier === "high"
            ? "Waktu pengiriman sangat ketat"
            : "Waktu pengiriman cukup ketat",
        description:
          "Sisa waktu menuju batas pengiriman relatif terbatas dibanding perkiraan durasi perjalanan.",
        evidenceItems,
        thresholdItems,
      };
    }

    case "EXTREME_UTILIZATION_95PLUS": {
      const wUtil = asFiniteNumber(ev.weight_utilization_ratio);
      const vUtil = asFiniteNumber(ev.volume_utilization_ratio);
      const maxUtil = asFiniteNumber(ev.max_utilization_ratio);
      const thUtil = asFiniteNumber(th.max_utilization_ratio_gte);

      const evidenceItems: string[] = [];
      if (wUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas berat: ${formatCapacityPercent(wUtil)}.`
        );
      }
      if (vUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas volume: ${formatCapacityPercent(vUtil)}.`
        );
      }
      if (maxUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas tertinggi: ${formatCapacityPercent(maxUtil)}.`
        );
      }

      const thresholdItems: string[] = [];
      if (thUtil !== null) {
        thresholdItems.push(
          `Prioritas tinggi: penggunaan kapasitas berat atau volume mencapai minimal ${formatCapacityPercent(
            thUtil
          )}.`
        );
      }

      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title: "Kapasitas kendaraan hampir penuh",
        description:
          "Muatan menggunakan hampir seluruh kapasitas kendaraan. Pastikan berat dan volume muatan sesuai kondisi aktual.",
        evidenceItems,
        thresholdItems,
      };
    }

    case "LONG_IDLE_TURNAROUND": {
      const turnaround = asFiniteNumber(ev.turnaround_time_hours);
      const thMed = asFiniteNumber(th.medium_if_turnaround_hours_gte);
      const thHigh = asFiniteNumber(th.high_if_turnaround_hours_gte);

      const evidenceItems: string[] = [];
      if (turnaround !== null) {
        evidenceItems.push(
          `Waktu persiapan dan tunggu menuju perjalanan balik: ${formatHoursHuman(
            turnaround
          )}.`
        );
      }

      const thresholdItems: string[] = [];
      if (thMed !== null) {
        thresholdItems.push(
          `Status perlu perhatian: waktu tunggu mencapai minimal ${formatHoursHuman(
            thMed
          )}.`
        );
      }
      if (thHigh !== null) {
        thresholdItems.push(
          `Prioritas tinggi: waktu tunggu mencapai minimal ${formatHoursHuman(
            thHigh
          )}.`
        );
      }

      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title:
          sev.tier === "high"
            ? "Waktu tunggu perjalanan sangat lama"
            : "Waktu tunggu perjalanan cukup lama",
        description:
          "Ada jeda yang cukup panjang sebelum kendaraan dapat melanjutkan perjalanan balik.",
        evidenceItems,
        thresholdItems,
      };
    }

    case "WEIGHT_VOLUME_IMBALANCE": {
      const wUtil = asFiniteNumber(ev.weight_utilization_ratio);
      const vUtil = asFiniteNumber(ev.volume_utilization_ratio);
      const imbalance = asFiniteNumber(ev.utilization_imbalance);
      const thImb = asFiniteNumber(th.utilization_imbalance_gte);

      const evidenceItems: string[] = [];
      if (wUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas berat: ${formatCapacityPercent(wUtil)}.`
        );
      }
      if (vUtil !== null) {
        evidenceItems.push(
          `Penggunaan kapasitas volume: ${formatCapacityPercent(vUtil)}.`
        );
      }
      if (imbalance !== null) {
        evidenceItems.push(
          `Selisih penggunaan berat dan volume: ${formatCapacityPercent(
            imbalance
          )}.`
        );
      }

      const thresholdItems: string[] = [];
      if (thImb !== null) {
        thresholdItems.push(
          `Status perlu perhatian: selisih penggunaan kapasitas berat dan volume mencapai minimal ${formatCapacityPercent(
            thImb
          )}.`
        );
      }

      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title: "Penggunaan kapasitas tidak seimbang",
        description:
          "Penggunaan kapasitas berat dan volume memiliki selisih yang besar.",
        evidenceItems,
        thresholdItems,
      };
    }

    default: {
      return {
        code: flag.code,
        severityLabel: sev.label,
        severityTier: sev.tier,
        title: flag.title,
        description: flag.description,
        evidenceItems: Object.entries(ev).map(
          ([k, v]) => `${getHumanFieldLabel(k)}: ${String(v)}`
        ),
        thresholdItems: Object.entries(th).map(
          ([k, v]) => `${getHumanFieldLabel(k)}: ${String(v)}`
        ),
      };
    }
  }
}

/**
 * Mengambil rasio penggunaan kapasitas berat dan volume (0-1), baik dari snapshot fitur
 * maupun dihitung langsung dari berat/volume muatan terhadap batas maksimal kendaraan.
 */
export function getCapacityUtilizationRatios(
  rec: BackhaulRecommendationItem
): { weightRatio: number | null; volumeRatio: number | null } {
  const weightFromRec =
    rec.explanation?.weight_utilization_ratio ??
    rec.features?.weight_utilization_ratio;
  const volumeFromRec =
    rec.explanation?.volume_utilization_ratio ??
    rec.features?.volume_utilization_ratio;

  const weightRatio =
    typeof weightFromRec === "number" && Number.isFinite(weightFromRec)
      ? weightFromRec
      : rec.vehicle.max_weight_kg > 0
        ? rec.shipment.weight_kg / rec.vehicle.max_weight_kg
        : null;

  const volumeRatio =
    typeof volumeFromRec === "number" && Number.isFinite(volumeFromRec)
      ? volumeFromRec
      : rec.vehicle.max_volume_m3 > 0
        ? rec.shipment.volume_m3 / rec.vehicle.max_volume_m3
        : null;

  return { weightRatio, volumeRatio };
}
