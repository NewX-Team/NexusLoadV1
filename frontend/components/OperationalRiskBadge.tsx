"use client";

import type {
  OperationalRiskFlag,
  OperationalRiskSeverity,
} from "@/lib/api/backhaul";
import {
  formatSeverityHuman,
  humanizeOperationalRiskFlag,
} from "@/lib/backhaul/humanize";

const SEVERITY_META: Record<
  "high" | "medium" | "low",
  { className: string; barClassName: string }
> = {
  high: {
    className: "border-[#8C3318]/45 bg-[#C8754D]/16 text-[#7C2D12]",
    barClassName: "bg-[#8C3318]",
  },
  medium: {
    className: "border-[#C8754D]/55 bg-[#C8754D]/12 text-[#8C3F19]",
    barClassName: "bg-[#C8754D]",
  },
  low: {
    className: "border-[#18324B]/20 bg-[#ECE7DA] text-[#18324B]/78",
    barClassName: "bg-[#18324B]/55",
  },
};

export function getOperationalRiskSeverityMeta(
  severity: OperationalRiskSeverity
) {
  const human = formatSeverityHuman(severity);
  const style = SEVERITY_META[human.tier];
  return {
    label: human.label,
    tier: human.tier,
    className: style.className,
    barClassName: style.barClassName,
  };
}

export function OperationalRiskBadge({
  flag,
  showDescription = false,
}: {
  flag: OperationalRiskFlag;
  showDescription?: boolean;
}) {
  const humanFlag = humanizeOperationalRiskFlag(flag);
  const style = SEVERITY_META[humanFlag.severityTier];

  if (showDescription) {
    return (
      <div
        className={`min-w-0 rounded-[4px] border px-3 py-2 text-left ${style.className}`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`h-2.5 w-1 shrink-0 rounded-[1px] ${style.barClassName}`}
            aria-hidden="true"
          />
          <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.04em]">
            {humanFlag.severityLabel}
          </span>
          <span className="min-w-0 whitespace-normal break-words text-xs font-semibold">
            {humanFlag.title}
          </span>
        </div>
        <p className="mt-1 pl-3 text-xs leading-relaxed opacity-90">
          {humanFlag.description}
        </p>
      </div>
    );
  }

  return (
    <span
      title={humanFlag.description}
      className={`inline-flex max-w-full min-w-0 items-start gap-2 rounded-[4px] border px-2.5 py-1 text-left text-xs font-medium sm:items-center ${style.className}`}
    >
      <span
        className={`mt-1 h-2.5 w-1 shrink-0 rounded-[1px] sm:mt-0 ${style.barClassName}`}
        aria-hidden="true"
      />
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide">
        {humanFlag.severityLabel}
      </span>
      <span className="min-w-0 whitespace-normal break-words leading-snug">
        {humanFlag.title}
      </span>
    </span>
  );
}
