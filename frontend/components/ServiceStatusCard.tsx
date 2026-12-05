"use client";

import type { ReactNode } from "react";
import type { ConnectionState } from "@/lib/api/health";

interface ServiceStatusCardProps {
  title: string;
  subtitle: string;
  methodAndPath: string;
  state: ConnectionState;
  httpStatus: number | null;
  endpointUrl: string;
  message: string;
  errorCode: string | null;
  extraContent?: ReactNode;
}

const STATE_CONFIG: Record<
  ConnectionState,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    borderClass: string;
  }
> = {
  loading: {
    label: "Memeriksa...",
    badgeClass:
      "bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800",
    dotClass: "bg-sky-500 animate-pulse",
    borderClass: "border-zinc-200 dark:border-zinc-800",
  },
  healthy: {
    label: "Terhubung",
    badgeClass:
      "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
    dotClass: "bg-emerald-500",
    borderClass: "border-emerald-200/80 dark:border-emerald-900/70",
  },
  error: {
    label: "Gagal Terhubung",
    badgeClass:
      "bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
    dotClass: "bg-rose-500",
    borderClass: "border-rose-200/80 dark:border-rose-900/70",
  },
};

export function ServiceStatusCard({
  title,
  subtitle,
  methodAndPath,
  state,
  httpStatus,
  endpointUrl,
  message,
  errorCode,
  extraContent,
}: ServiceStatusCardProps) {
  const config = STATE_CONFIG[state];

  return (
    <section
      aria-live="polite"
      className={`flex flex-col justify-between rounded-2xl border bg-white p-6 shadow-sm transition-colors dark:bg-zinc-900 ${config.borderClass}`}
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              {title}
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {subtitle}
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${config.badgeClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${config.dotClass}`} />
            {config.label}
          </span>
        </div>

        <div className="mt-5 rounded-xl border border-zinc-100 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
            <code className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
              {methodAndPath}
            </code>
            {httpStatus !== null && (
              <span className="rounded bg-zinc-200/70 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                HTTP {httpStatus}
              </span>
            )}
          </div>

          <p className="mt-1.5 break-all font-mono text-xs text-zinc-500 dark:text-zinc-400">
            {endpointUrl}
          </p>

          <div className="mt-4 border-t border-zinc-200/80 pt-3 dark:border-zinc-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              Respons
            </span>
            {state === "loading" ? (
              <div className="mt-2 flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                Menunggu respons aktual dari server...
              </div>
            ) : (
              <p
                className={`mt-1 text-sm font-medium ${
                  state === "error"
                    ? "text-rose-700 dark:text-rose-300"
                    : "text-zinc-800 dark:text-zinc-100"
                }`}
              >
                {message}
              </p>
            )}

            {state === "error" && errorCode && (
              <p className="mt-2 font-mono text-xs text-rose-600/90 dark:text-rose-400">
                Kode Error: {errorCode}
              </p>
            )}
          </div>
        </div>
      </div>

      {extraContent && <div className="mt-4">{extraContent}</div>}
    </section>
  );
}
