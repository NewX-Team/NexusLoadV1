"use client";

import type { BackhaulRecommendationStatus } from "@/lib/api/backhaul";
import { formatRecommendationStatusHuman } from "@/lib/backhaul/humanize";

const BACKHAUL_STATUS_STYLE: Record<BackhaulRecommendationStatus, string> = {
  suggested: "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B]",
  viewed: "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]",
  accepted: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  dismissed: "border-[#18324B]/18 bg-[#ECE7DA] text-[#18324B]/65",
  expired: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
};

export function BackhaulStatusBadge({
  status,
}: {
  status: BackhaulRecommendationStatus | string;
}) {
  const style =
    BACKHAUL_STATUS_STYLE[status as BackhaulRecommendationStatus] ??
    "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/74";

  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold ${style}`}
    >
      {formatRecommendationStatusHuman(status)}
    </span>
  );
}
