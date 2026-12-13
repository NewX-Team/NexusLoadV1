"use client";

import type { TripReportType, TripStatus } from "@/lib/api/trips";
import type { VehicleInspectionStatus } from "@/lib/api/vehicles";
import {
  DRIVER_REPORT_TYPE_META,
  formatDriverTripStatusHuman,
  formatDriverVehicleInspectionHuman,
} from "@/lib/driver/humanize";

const DRIVER_TRIP_STATUS_STYLE: Record<string, string> = {
  in_transit: "border-[#C8754D]/70 bg-[#C8754D]/16 text-[#8C3F19]",
  scheduled: "border-[#18324B]/30 bg-[#18324B]/10 text-[#18324B]",
  completed: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  cancelled: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
};

const DRIVER_REPORT_TYPE_STYLE: Record<TripReportType, string> = {
  departure: "border-[#18324B]/32 bg-[#18324B]/10 text-[#18324B]",
  checkpoint: "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]",
  incident: "border-[#8C3318] bg-[#8C3318] text-[#FBF9F4]",
  arrival: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
};

const DRIVER_INSPECTION_STYLE: Record<string, string> = {
  fit: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  needs_attention: "border-[#C8754D]/65 bg-[#C8754D]/15 text-[#8C3F19]",
  not_roadworthy: "border-[#8C3318] bg-[#8C3318] text-[#FBF9F4]",
  unknown: "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]/80",
};

export function DriverTripStatusBadge({ status }: { status: TripStatus }) {
  const style =
    DRIVER_TRIP_STATUS_STYLE[status] ??
    "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]";
  const { label } = formatDriverTripStatusHuman(status);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${style}`}
    >
      {label}
    </span>
  );
}

export function DriverReportTypeBadge({ type }: { type: TripReportType }) {
  const style = DRIVER_REPORT_TYPE_STYLE[type];
  const meta = DRIVER_REPORT_TYPE_META[type];

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${style}`}
    >
      {meta.label}
    </span>
  );
}

export function DriverVehicleInspectionBadge({
  status,
}: {
  status: VehicleInspectionStatus;
}) {
  const style =
    DRIVER_INSPECTION_STYLE[status] ?? DRIVER_INSPECTION_STYLE.unknown;
  const { label } = formatDriverVehicleInspectionHuman(status);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${style}`}
    >
      {label}
    </span>
  );
}
