"use client";

import type {
  VehicleInspectionStatus,
  VehicleOperationalStatus,
} from "@/lib/api/vehicles";

const OPERATIONAL_STATUS_META: Record<
  VehicleOperationalStatus,
  { label: string; className: string }
> = {
  active: {
    label: "Aktif",
    className:
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  },
  in_maintenance: {
    label: "Perawatan",
    className:
      "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
  },
  inactive: {
    label: "Nonaktif",
    className:
      "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
  },
  retired: {
    label: "Pensiun (Retired)",
    className:
      "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
  },
};

const INSPECTION_STATUS_META: Record<
  VehicleInspectionStatus,
  { label: string; className: string }
> = {
  unknown: {
    label: "Belum Diinspeksi",
    className:
      "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
  },
  fit: {
    label: "Layak Jalan",
    className:
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  },
  needs_attention: {
    label: "Perlu Perhatian",
    className:
      "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
  },
  not_roadworthy: {
    label: "Tidak Layak Jalan",
    className:
      "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
  },
};

export function OperationalStatusBadge({
  status,
}: {
  status: VehicleOperationalStatus;
}) {
  const meta = OPERATIONAL_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function InspectionStatusBadge({
  status,
}: {
  status: VehicleInspectionStatus;
}) {
  const meta = INSPECTION_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
