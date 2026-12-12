"use client";

import type { BackhaulRecommendationStatus } from "@/lib/api/backhaul";

const BACKHAUL_STATUS_META: Record<
  BackhaulRecommendationStatus,
  { label: string; className: string }
> = {
  suggested: {
    label: "Disarankan",
    className:
      "bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800",
  },
  viewed: {
    label: "Sudah Dilihat",
    className:
      "bg-slate-100 text-slate-700 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
  },
  accepted: {
    label: "Diterima",
    className:
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
  },
  dismissed: {
    label: "Diabaikan",
    className:
      "bg-zinc-100 text-zinc-600 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700",
  },
  expired: {
    label: "Kedaluwarsa",
    className:
      "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
  },
};

export function BackhaulStatusBadge({
  status,
}: {
  status: BackhaulRecommendationStatus | string;
}) {
  const meta =
    BACKHAUL_STATUS_META[status as BackhaulRecommendationStatus] ?? {
      label: status,
      className:
        "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
    };

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
