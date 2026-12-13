import type { BookingStatus } from "@/lib/api/bookings";

const BOOKING_STATUS_CONFIG: Record<
  BookingStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pending",
    className: "border-[#C8754D]/60 bg-[#C8754D]/16 text-[#8C3F19]",
  },
  confirmed: {
    label: "Confirmed",
    className: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  },
  in_progress: {
    label: "In Progress",
    className: "border-[#18324B]/50 bg-[#18324B]/16 text-[#18324B]",
  },
  completed: {
    label: "Completed",
    className: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/74",
  },
  rejected: {
    label: "Rejected",
    className: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
  },
};

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  const cfg = BOOKING_STATUS_CONFIG[status] ?? BOOKING_STATUS_CONFIG.pending;
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}
