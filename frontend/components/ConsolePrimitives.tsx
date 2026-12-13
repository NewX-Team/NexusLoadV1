import type { ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
} from "lucide-react";

export const consoleInputClass =
  "min-h-10 w-full rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-2 text-sm text-[#18324B] placeholder:text-[#18324B]/42 transition-colors hover:border-[#18324B]/38 focus:border-[#18324B] focus:outline-none focus:ring-2 focus:ring-[#C8754D]/35 disabled:cursor-not-allowed disabled:bg-[#ECE7DA] disabled:opacity-65";

export const consoleSelectClass =
  "min-h-10 rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-2 text-sm text-[#18324B] transition-colors hover:border-[#18324B]/38 focus:border-[#18324B] focus:outline-none focus:ring-2 focus:ring-[#C8754D]/35 disabled:cursor-not-allowed disabled:bg-[#ECE7DA] disabled:opacity-65";

export const consolePrimaryBtnClass =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-[6px] bg-[#18324B] px-4 py-2 text-xs font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm";

export const consoleAccentBtnClass =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-[6px] bg-[#C8754D] px-4 py-2 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B3623B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18324B] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm";

export const consoleSecondaryBtnClass =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] px-3.5 py-2 text-xs font-semibold text-[#18324B] transition-colors hover:bg-[#ECE7DA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm";

export const consoleDangerBtnClass =
  "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 px-3.5 py-2 text-xs font-semibold text-[#7C2D12] transition-colors hover:bg-[#8C3318]/18 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm";

export const consolePanelClass =
  "rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]";

const VERIFICATION_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  verified: {
    label: "Verified",
    className: "border-[#18324B]/35 bg-[#18324B] text-[#F4F1E8]",
  },
  under_review: {
    label: "Under Review",
    className: "border-[#18324B]/28 bg-[#18324B]/10 text-[#18324B]",
  },
  pending: {
    label: "Pending",
    className: "border-[#C8754D]/55 bg-[#C8754D]/14 text-[#8C3F19]",
  },
  rejected: {
    label: "Rejected",
    className: "border-[#8C3318]/50 bg-[#8C3318]/12 text-[#7C2D12]",
  },
  suspended: {
    label: "Suspended",
    className: "border-[#8C3318]/65 bg-[#7C2D12] text-[#F4F1E8]",
  },
};

export function VerificationStatusTag({ status }: { status?: string | null }) {
  const normalized = (status || "pending").toLowerCase();
  const meta = VERIFICATION_STATUS_META[normalized] ?? {
    label: status || "Pending",
    className: "border-[#18324B]/25 bg-[#ECE7DA] text-[#18324B]",
  };

  return (
    <span
      className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function ConsolePageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-[#18324B]/15 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9A4B28]">
            <span
              className="inline-block h-2 w-0.5 bg-[#C8754D]"
              aria-hidden="true"
            />
            <span>{eyebrow}</span>
          </p>
        )}
        <h1 className="mt-1 text-xl font-bold tracking-tight text-[#18324B] sm:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[#18324B]/74">
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {actions}
        </div>
      )}
    </div>
  );
}

export interface MetricItem {
  label: string;
  value: string | number;
  note?: string;
  accent?: "default" | "navy" | "terracotta" | "danger";
}

export function ConsoleMetricStrip({ items }: { items: MetricItem[] }) {
  const gridColsClass =
    items.length === 3
      ? "sm:grid-cols-3"
      : items.length === 4
      ? "grid-cols-2 lg:grid-cols-4"
      : items.length === 5
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
      : "grid-cols-2 sm:grid-cols-4";

  return (
    <div
      className={`grid ${gridColsClass} divide-y divide-[#18324B]/12 overflow-hidden rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] sm:divide-x sm:divide-y-0`}
    >
      {items.map((item) => {
        const valueColor =
          item.accent === "terracotta"
            ? "text-[#9A4B28]"
            : item.accent === "danger"
            ? "text-[#7C2D12]"
            : "text-[#18324B]";

        return (
          <div key={item.label} className="px-4 py-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/64">
              {item.label}
            </p>
            <p className={`mt-1 font-mono text-2xl font-bold ${valueColor}`}>
              {item.value}
            </p>
            {item.note && (
              <p className="mt-0.5 text-[11px] text-[#18324B]/60">
                {item.note}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ConsoleAlert({
  tone,
  title,
  children,
  className = "",
}: {
  tone: "info" | "success" | "warning" | "error";
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const config = {
    info: {
      role: "status" as const,
      style: "border-[#18324B]/24 bg-[#ECE7DA] text-[#18324B]",
      Icon: Info,
      iconClass: "text-[#18324B]",
    },
    success: {
      role: "status" as const,
      style: "border-[#18324B]/32 bg-[#18324B]/8 text-[#18324B]",
      Icon: CheckCircle2,
      iconClass: "text-[#18324B]",
    },
    warning: {
      role: "status" as const,
      style: "border-[#C8754D]/55 bg-[#C8754D]/12 text-[#7C2D12]",
      Icon: AlertTriangle,
      iconClass: "text-[#9A4B28]",
    },
    error: {
      role: "alert" as const,
      style: "border-[#8C3318]/45 bg-[#8C3318]/10 text-[#7C2D12]",
      Icon: AlertCircle,
      iconClass: "text-[#8C3318]",
    },
  }[tone];

  const Icon = config.Icon;

  return (
    <div
      role={config.role}
      className={`flex items-start gap-3 rounded-[6px] border px-4 py-3 text-sm ${config.style} ${className}`}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${config.iconClass}`}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        <div className="leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

export function ConsoleGateCard({
  tone = "warning",
  title,
  description,
  badge,
  actions,
}: {
  tone?: "warning" | "error" | "info";
  title: string;
  description: string;
  badge?: ReactNode;
  actions?: ReactNode;
}) {
  const borderClass =
    tone === "error"
      ? "border-[#8C3318]/40"
      : tone === "warning"
      ? "border-[#C8754D]/50"
      : "border-[#18324B]/20";

  return (
    <div
      className={`mx-auto max-w-2xl rounded-[6px] border ${borderClass} bg-[#FBF9F4] p-6`}
    >
      <div className="flex items-start gap-3">
        <ShieldAlert
          className="mt-0.5 h-5 w-5 shrink-0 text-[#9A4B28]"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg font-bold text-[#18324B]">{title}</h1>
            {badge}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[#18324B]/78">
            {description}
          </p>
          {actions && (
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
