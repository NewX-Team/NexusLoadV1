import type { ShipmentStatus } from "@/lib/api/shipments";

const SHIPMENT_STATUS_CONFIG: Record<
  ShipmentStatus,
  { label: string; className: string }
> = {
  draft: {
    label: "Draft",
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/74",
  },
  open: {
    label: "Open",
    className: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  },
  matched: {
    label: "Matched",
    className: "border-[#18324B]/50 bg-[#18324B]/16 text-[#18324B]",
  },
  in_transit: {
    label: "In Transit",
    className: "border-[#C8754D]/60 bg-[#C8754D]/16 text-[#8C3F19]",
  },
  completed: {
    label: "Completed",
    className: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
  },
};

export function ShipmentStatusBadge({ status }: { status: ShipmentStatus }) {
  const cfg = SHIPMENT_STATUS_CONFIG[status] ?? SHIPMENT_STATUS_CONFIG.open;
  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}
