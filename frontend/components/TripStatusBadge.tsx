"use client";

import type { TripReportType, TripStatus } from "@/lib/api/trips";

const TRIP_STATUS_META: Record<
  TripStatus,
  { label: string; className: string }
> = {
  draft: {
    label: "Draft",
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/74",
  },
  scheduled: {
    label: "Terjadwal (Scheduled)",
    className: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  },
  in_transit: {
    label: "Dalam Perjalanan (In Transit)",
    className: "border-[#C8754D]/60 bg-[#C8754D]/16 text-[#8C3F19]",
  },
  completed: {
    label: "Selesai (Completed)",
    className: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  },
  cancelled: {
    label: "Dibatalkan (Cancelled)",
    className: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
  },
};

const REPORT_TYPE_META: Record<
  TripReportType,
  { label: string; className: string }
> = {
  departure: {
    label: "Keberangkatan",
    className: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  },
  checkpoint: {
    label: "Checkpoint",
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/78",
  },
  incident: {
    label: "Insiden",
    className: "border-[#8C3318]/55 bg-[#8C3318] text-[#FBF9F4]",
  },
  arrival: {
    label: "Kedatangan",
    className: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  },
};

export function TripStatusBadge({ status }: { status: TripStatus }) {
  const meta = TRIP_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function ReportTypeBadge({ type }: { type: TripReportType }) {
  const meta = REPORT_TYPE_META[type];
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
