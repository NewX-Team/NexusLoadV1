import type {
  OfficialVehicleInspectionResult,
  VehicleInspectionStatus,
} from "@/lib/api/vehicles";
import { formatInspectionStatusHuman } from "@/lib/backhaul/humanize";

export interface AdminLabelMeta {
  label: string;
  helper: string;
}

export function formatCompanyVerificationHuman(
  status?: string | null
): AdminLabelMeta {
  switch ((status || "pending").toLowerCase()) {
    case "verified":
      return {
        label: "Terverifikasi",
        helper:
          "Perusahaan aktif dan memiliki akses penuh untuk mengoperasikan armada, pengemudi, perjalanan, serta pemindaian muatan balik.",
      };
    case "under_review":
      return {
        label: "Perlu Tinjauan",
        helper:
          "Profil dan dokumen legalitas sudah diunggah oleh perusahaan dan menunggu pemeriksaan Super Admin.",
      };
    case "pending":
      return {
        label: "Menunggu Dokumen",
        helper:
          "Perusahaan belum melengkapi pengajuan dokumen legalitas untuk diverifikasi.",
      };
    case "rejected":
      return {
        label: "Ditolak",
        helper:
          "Pengajuan verifikasi ditolak. Perusahaan harus memperbarui profil atau mengunggah ulang dokumen legalitas sesuai catatan peninjauan.",
      };
    case "suspended":
      return {
        label: "Ditangguhkan",
        helper:
          "Akses operasional perusahaan sedang ditangguhkan oleh administrator platform.",
      };
    default:
      return {
        label: status ? String(status) : "Menunggu Dokumen",
        helper: "Status verifikasi perusahaan tercatat pada sistem.",
      };
  }
}

export function formatDocumentReviewHuman(status?: string | null): AdminLabelMeta {
  switch ((status || "pending").toLowerCase()) {
    case "approved":
      return {
        label: "Disetujui",
        helper: "Dokumen dinyatakan valid pada pemeriksaan verifikasi perusahaan.",
      };
    case "rejected":
      return {
        label: "Ditolak",
        helper:
          "Dokumen belum memenuhi syarat dan perusahaan diminta mengganti atau memperbarui berkas.",
      };
    case "pending":
    default:
      return {
        label: "Menunggu Pemeriksaan",
        helper: "Dokumen legalitas siap diperiksa oleh Super Admin.",
      };
  }
}

export function formatDocumentTypeHuman(documentType?: string | null): string {
  const normalized = (documentType || "").trim().toLowerCase();
  const mapping: Record<string, string> = {
    nib: "NIB (Nomor Induk Berusaha)",
    siup: "SIUP (Surat Izin Usaha Perdagangan)",
    npwp: "NPWP Perusahaan",
    akta: "Akta Pendirian Perusahaan",
    akta_perusahaan: "Akta Pendirian Perusahaan",
    tdp: "TDP (Tanda Daftar Perusahaan)",
    izin_usaha: "Izin Usaha Angkutan / Logistik",
    sipa: "Surat Izin Penyelenggaraan Angkutan",
    ktp_penanggung_jawab: "Identitas Penanggung Jawab",
    sk_kemenkumham: "SK Kemenkumham",
    other: "Dokumen Legalitas Pendukung",
  };
  if (mapping[normalized]) {
    return mapping[normalized];
  }
  if (!normalized) {
    return "Dokumen Legalitas";
  }
  return normalized
    .replaceAll("_", " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatInspectionStatusAdmin(
  status?: VehicleInspectionStatus | string | null
): { label: string; helper: string; impactSummary: string } {
  const base = formatInspectionStatusHuman(status);
  switch ((status || "unknown").toLowerCase()) {
    case "fit":
      return {
        ...base,
        impactSummary:
          "Kendaraan memenuhi persyaratan teknis resmi dan dapat dipasangkan pada operasional perjalanan serta peluang muatan balik tanpa penalti kondisi inspeksi.",
      };
    case "needs_attention":
      return {
        ...base,
        impactSummary:
          "Kendaraan tetap dapat beroperasi, tetapi catatan temuan inspeksi memunculkan peringatan perawatan bagi perusahaan serta memengaruhi penilaian kesesuaian muatan balik.",
      };
    case "not_roadworthy":
      return {
        ...base,
        impactSummary:
          "Kendaraan dinyatakan tidak layak jalan dan tidak akan dipasangkan dalam rekomendasi peluang muatan balik sampai inspeksi ulang menyatakan kondisi layak.",
      };
    case "unknown":
    default:
      return {
        ...base,
        impactSummary:
          "Kendaraan belum memiliki catatan inspeksi resmi dari Super Admin.",
      };
  }
}

export const OFFICIAL_INSPECTION_OPTIONS: Array<{
  value: OfficialVehicleInspectionResult;
  label: string;
  impactDescription: string;
}> = [
  {
    value: "fit",
    label: "Layak Jalan",
    impactDescription:
      "Kondisi armada dinyatakan memenuhi syarat keselamatan operasional dan siap melayani rute pengangkutan.",
  },
  {
    value: "needs_attention",
    label: "Perlu Perhatian",
    impactDescription:
      "Terdapat catatan teknis yang perlu ditindaklanjuti; perusahaan akan menerima penanda inspeksi perlu perhatian.",
  },
  {
    value: "not_roadworthy",
    label: "Tidak Layak Jalan",
    impactDescription:
      "Menandai kendaraan tidak memenuhi syarat operasi dan mengeluarkannya dari kandidat muatan balik hingga dinyatakan layak kembali.",
  },
];

export function formatAdminDate(value?: string | null): string {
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

export function formatAdminDateTime(value?: string | null): string {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
