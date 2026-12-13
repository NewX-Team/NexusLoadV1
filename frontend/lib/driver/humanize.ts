import type { TripReportType, TripStatus } from "@/lib/api/trips";
import type {
  VehicleInspectionStatus,
  VehicleOperationalStatus,
} from "@/lib/api/vehicles";

export interface DriverLabelMeta {
  label: string;
  helper: string;
}

export function formatDriverTripStatusHuman(
  status?: TripStatus | string | null
): DriverLabelMeta {
  switch ((status || "").toLowerCase()) {
    case "in_transit":
      return {
        label: "Dalam Perjalanan",
        helper:
          "Keberangkatan telah dikonfirmasi. Anda dapat memperbarui perkembangan perjalanan, melaporkan kendala, atau melaporkan kedatangan.",
      };
    case "scheduled":
      return {
        label: "Dijadwalkan",
        helper:
          "Tugas perjalanan siap dijalankan. Kirim laporan keberangkatan ketika kendaraan mulai berangkat.",
      };
    case "completed":
      return {
        label: "Selesai",
        helper:
          "Kedatangan di tujuan telah dikonfirmasi dan perjalanan ini sudah selesai.",
      };
    case "cancelled":
      return {
        label: "Dibatalkan",
        helper: "Perjalanan dibatalkan oleh perusahaan pengelola.",
      };
    default:
      return {
        label: status ? String(status) : "Status Perjalanan",
        helper: "Status perjalanan tercatat di sistem.",
      };
  }
}

export interface DriverReportMeta {
  label: string;
  actionLabel: string;
  shortLabel: string;
  description: string;
  locationPlaceholder: string;
  notesLabel: string;
  notesPlaceholder: string;
  notesRequired: boolean;
}

export const DRIVER_REPORT_TYPE_META: Record<TripReportType, DriverReportMeta> = {
  departure: {
    label: "Keberangkatan",
    actionLabel: "Lapor keberangkatan",
    shortLabel: "Keberangkatan",
    description: "Konfirmasikan bahwa kendaraan telah memulai perjalanan.",
    locationPlaceholder:
      "Contoh: Pool Perusahaan Jakarta Timur / Gerbang Muat Cikarang",
    notesLabel: "Catatan Keberangkatan (Opsional)",
    notesPlaceholder:
      "Contoh: Muatan sudah diperiksa dan segel kendaraan terpasang lengkap.",
    notesRequired: false,
  },
  checkpoint: {
    label: "Perkembangan Perjalanan",
    actionLabel: "Perbarui laporan perjalanan",
    shortLabel: "Perkembangan",
    description:
      "Catat perkembangan perjalanan saat melewati titik pemeriksaan atau lokasi tertentu.",
    locationPlaceholder:
      "Contoh: Rest Area KM 102 Tol Cipali / Simpang Pejagan",
    notesLabel: "Catatan Perkembangan (Opsional)",
    notesPlaceholder:
      "Contoh: Kondisi lalu lintas lancar, muatan aman, melanjutkan ke titik berikutnya.",
    notesRequired: false,
  },
  incident: {
    label: "Kendala Perjalanan",
    actionLabel: "Laporkan kendala",
    shortLabel: "Kendala",
    description:
      "Laporkan masalah atau kejadian yang memengaruhi perjalanan.",
    locationPlaceholder:
      "Contoh: Bahu Jalan Tol KM 184 Arah Timur / Area Bongkar Gudang",
    notesLabel: "Penjelasan Kendala",
    notesPlaceholder:
      "Jelaskan kendala secara ringkas dan jelas (minimal 3 karakter), misalnya ban bocor, kemacetan berat, atau penundaan bongkar.",
    notesRequired: true,
  },
  arrival: {
    label: "Kedatangan",
    actionLabel: "Laporkan kedatangan",
    shortLabel: "Kedatangan",
    description: "Konfirmasikan bahwa kendaraan telah tiba di tujuan.",
    locationPlaceholder:
      "Contoh: Gudang Tujuan Rungkut Industri, Surabaya",
    notesLabel: "Catatan Kedatangan (Opsional)",
    notesPlaceholder:
      "Contoh: Tiba di lokasi tujuan dan menunggu serah terima muatan.",
    notesRequired: false,
  },
};

export function formatDriverVehicleOperationalHuman(
  status?: VehicleOperationalStatus | string | null
): string {
  switch ((status || "").toLowerCase()) {
    case "active":
      return "Aktif";
    case "in_maintenance":
      return "Sedang Perawatan";
    case "inactive":
      return "Nonaktif";
    case "retired":
      return "Tidak Beroperasi";
    default:
      return status ? String(status) : "-";
  }
}

export function formatDriverVehicleInspectionHuman(
  status?: VehicleInspectionStatus | string | null
): { label: string; helper: string } {
  switch ((status || "unknown").toLowerCase()) {
    case "fit":
      return {
        label: "Layak Jalan",
        helper: "Hasil inspeksi terakhir menyatakan kendaraan layak beroperasi.",
      };
    case "needs_attention":
      return {
        label: "Perlu Perhatian",
        helper:
          "Terdapat catatan pemeriksaan teknis dari pengelola platform. Perhatikan kondisi kendaraan sebelum berangkat.",
      };
    case "not_roadworthy":
      return {
        label: "Tidak Layak Jalan",
        helper:
          "Kendaraan dinyatakan tidak layak jalan hingga inspeksi resmi berikutnya.",
      };
    case "unknown":
    default:
      return {
        label: "Belum Diinspeksi",
        helper: "Belum ada catatan inspeksi resmi pada kendaraan ini.",
      };
  }
}

export function formatDriverDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDriverShortDate(value?: string | null): string {
  if (!value) return "-";
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const parsed = dateOnlyMatch
    ? new Date(
        Number(dateOnlyMatch[1]),
        Number(dateOnlyMatch[2]) - 1,
        Number(dateOnlyMatch[3])
      )
    : new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatTripShortCode(tripId: string): string {
  return `TRP-${tripId.slice(0, 8).toUpperCase()}`;
}
