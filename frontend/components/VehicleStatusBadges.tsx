"use client";

import type {
  VehicleInspectionStatus,
  VehicleOperationalStatus,
} from "@/lib/api/vehicles";
import { formatInspectionStatusHuman } from "@/lib/backhaul/humanize";

const OPERATIONAL_STATUS_META: Record<
  VehicleOperationalStatus,
  { label: string; className: string }
> = {
  active: {
    label: "Aktif",
    className: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  },
  in_maintenance: {
    label: "Perawatan",
    className: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
  },
  inactive: {
    label: "Nonaktif",
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/72",
  },
  retired: {
    label: "Pensiun (Retired)",
    className: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
  },
};

const INSPECTION_STATUS_STYLE: Record<VehicleInspectionStatus, string> = {
  unknown: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/72",
  fit: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  needs_attention: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
  not_roadworthy: "border-[#8C3318]/55 bg-[#8C3318] text-[#FBF9F4]",
};

export function OperationalStatusBadge({
  status,
}: {
  status: VehicleOperationalStatus;
}) {
  const meta = OPERATIONAL_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}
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
  const style = INSPECTION_STATUS_STYLE[status] ?? INSPECTION_STATUS_STYLE.unknown;
  const { label } = formatInspectionStatusHuman(status);
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${style}`}
    >
      {label}
    </span>
  );
}
