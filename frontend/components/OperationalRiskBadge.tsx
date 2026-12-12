"use client";

import type { OperationalRiskFlag, OperationalRiskSeverity } from "@/lib/api/backhaul";

const SEVERITY_META: Record<
  "critical" | "high" | "medium" | "low",
  { label: string; className: string; dotClassName: string }
> = {
  critical: {
    label: "CRITICAL",
    className:
      "bg-rose-50 text-rose-800 ring-1 ring-rose-300 dark:bg-rose-950/70 dark:text-rose-200 dark:ring-rose-800",
    dotClassName: "bg-rose-600 dark:bg-rose-400",
  },
  high: {
    label: "HIGH",
    className:
      "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
    dotClassName: "bg-rose-500 dark:bg-rose-400",
  },
  medium: {
    label: "MEDIUM",
    className:
      "bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
    dotClassName: "bg-amber-500 dark:bg-amber-400",
  },
  low: {
    label: "LOW",
    className:
      "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
    dotClassName: "bg-zinc-500 dark:bg-zinc-400",
  },
};

export function getOperationalRiskSeverityMeta(severity: OperationalRiskSeverity) {
  const normalized = String(severity || "").toLowerCase();
  if (
    normalized === "critical" ||
    normalized === "high" ||
    normalized === "medium" ||
    normalized === "low"
  ) {
    return SEVERITY_META[normalized];
  }

  return {
    label: String(severity || "INFO").toUpperCase(),
    className:
      "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
    dotClassName: "bg-zinc-500 dark:bg-zinc-400",
  };
}

export function OperationalRiskBadge({ flag }: { flag: OperationalRiskFlag }) {
  const meta = getOperationalRiskSeverityMeta(flag.severity);

  return (
    <span
      title={`${flag.code}: ${flag.description}`}
      className={`inline-flex max-w-full min-w-0 items-start gap-1.5 rounded-lg px-2.5 py-1 text-left text-xs font-medium sm:items-center ${meta.className}`}
    >
      <span
        className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full sm:mt-0 ${meta.dotClassName}`}
        aria-hidden="true"
      />
      <span className="shrink-0 font-mono text-[10px] font-semibold tracking-wide">
        {meta.label}
      </span>
      <span className="min-w-0 whitespace-normal break-words leading-snug">
        {flag.title}
      </span>
    </span>
  );
}
