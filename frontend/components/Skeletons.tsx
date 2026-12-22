import type { ReactNode } from "react";

interface SkeletonBlockProps {
  className?: string;
  tone?: "light" | "dark";
}

export function SkeletonBlock({
  className = "",
  tone = "light",
}: SkeletonBlockProps) {
  const baseClass = tone === "dark" ? "nl-skeleton-dark" : "nl-skeleton";
  return <div className={`${baseClass} rounded-[4px] ${className}`} aria-hidden="true" />;
}

function SkeletonRegion({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export function PageHeaderSkeleton({
  hasAction = true,
}: {
  hasAction?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-[#18324B]/14 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 flex-1 space-y-2">
        <SkeletonBlock className="h-3 w-36" />
        <SkeletonBlock className="h-7 w-64 max-w-full sm:h-8 sm:w-80" />
        <SkeletonBlock className="h-4 w-full max-w-xl" />
      </div>
      {hasAction && (
        <SkeletonBlock className="h-10 w-40 shrink-0 rounded-[6px]" />
      )}
    </div>
  );
}

export function MetricStripSkeleton({ count = 4 }: { count?: number }) {
  const gridClass =
    count === 5
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
      : count === 3
        ? "grid-cols-1 sm:grid-cols-3"
        : "grid-cols-2 lg:grid-cols-4";

  return (
    <div
      className={`grid ${gridClass} overflow-hidden rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]`}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="space-y-2.5 border-b border-r border-[#18324B]/10 p-4 last:border-r-0"
        >
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-7 w-14" />
        </div>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 5,
  columns = 5,
  compact = false,
  label = "Memuat baris data...",
}: {
  rows?: number;
  columns?: number;
  compact?: boolean;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="divide-y divide-[#18324B]/10"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          className={`flex flex-wrap items-center justify-between gap-3 ${
            compact ? "px-4 py-3" : "px-5 py-3.5"
          }`}
        >
          {Array.from({ length: columns }).map((__, colIdx) => (
            <SkeletonBlock
              key={colIdx}
              className={`h-4 ${
                colIdx === 0
                  ? "w-44 max-w-full sm:w-52"
                  : colIdx === columns - 1
                    ? "h-8 w-24 rounded-[6px]"
                    : "w-24 sm:w-28"
              }`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardListSkeleton({
  count = 3,
  label = "Memuat daftar...",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="space-y-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap gap-2">
                <SkeletonBlock className="h-5 w-24 rounded-[4px]" />
                <SkeletonBlock className="h-5 w-32 rounded-[4px]" />
              </div>
              <SkeletonBlock className="h-5 w-60 max-w-full" />
            </div>
            <SkeletonBlock className="h-9 w-28 shrink-0 rounded-[6px]" />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <SkeletonBlock className="h-4 w-full" />
            <SkeletonBlock className="h-4 w-4/5" />
            <SkeletonBlock className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

export function DashboardSkeleton({
  label = "Memuat ringkasan ruang kerja...",
}: {
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-6">
      <PageHeaderSkeleton hasAction />
      <MetricStripSkeleton count={4} />
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-3 border-b border-[#18324B]/12 pb-3">
            <SkeletonBlock className="h-5 w-44" />
            <SkeletonBlock className="h-8 w-28 rounded-[6px]" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#18324B]/10 bg-[#F4F1E8]/55 p-3.5"
              >
                <div className="space-y-2">
                  <SkeletonBlock className="h-4 w-48" />
                  <SkeletonBlock className="h-3 w-36" />
                </div>
                <SkeletonBlock className="h-6 w-20" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-4 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5 lg:col-span-5">
          <SkeletonBlock className="h-5 w-40" />
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-11 w-full rounded-[6px]" />
            ))}
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function TablePageSkeleton({
  metricCount = 4,
  rows = 5,
  columns = 5,
  hasAction = true,
  label = "Memuat data halaman...",
}: {
  metricCount?: number;
  rows?: number;
  columns?: number;
  hasAction?: boolean;
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-6">
      <PageHeaderSkeleton hasAction={hasAction} />
      {metricCount > 0 && <MetricStripSkeleton count={metricCount} />}
      <div className="overflow-hidden rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]">
        <div className="flex flex-col gap-3 border-b border-[#18324B]/14 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row">
            <SkeletonBlock className="h-10 flex-1 rounded-[6px]" />
            <SkeletonBlock className="h-10 w-28 shrink-0 rounded-[6px]" />
          </div>
          <SkeletonBlock className="h-10 w-44 shrink-0 rounded-[6px]" />
        </div>
        <div className="border-b border-[#18324B]/12 bg-[#ECE7DA]/65 px-5 py-2.5">
          <SkeletonBlock className="h-3 w-full max-w-2xl" />
        </div>
        <TableRowsSkeleton rows={rows} columns={columns} />
      </div>
    </SkeletonRegion>
  );
}

export function BackhaulPageSkeleton({
  label = "Memuat peluang muatan balik...",
}: {
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-6">
      <PageHeaderSkeleton hasAction />
      <div className="rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1 space-y-2">
            <SkeletonBlock className="h-3 w-40" />
            <SkeletonBlock className="h-10 w-full rounded-[6px]" />
          </div>
          <SkeletonBlock className="h-10 w-44 shrink-0 rounded-[6px]" />
        </div>
      </div>
      <MetricStripSkeleton count={4} />
      <div className="space-y-4">
        {Array.from({ length: 2 }).map((_, idx) => (
          <div
            key={idx}
            className="overflow-hidden rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#18324B]/14 bg-[#ECE7DA]/45 px-5 py-4">
              <div className="space-y-2">
                <SkeletonBlock className="h-3 w-36" />
                <SkeletonBlock className="h-6 w-64 max-w-full" />
                <SkeletonBlock className="h-3.5 w-72 max-w-full" />
              </div>
              <div className="flex gap-2">
                <SkeletonBlock className="h-6 w-20" />
                <SkeletonBlock className="h-6 w-24" />
              </div>
            </div>
            <div className="grid lg:grid-cols-12 lg:divide-x lg:divide-[#18324B]/12">
              <div className="space-y-4 p-5 lg:col-span-7">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <SkeletonBlock className="h-3 w-28" />
                    <SkeletonBlock className="h-5 w-44" />
                    <SkeletonBlock className="h-3.5 w-36" />
                  </div>
                  <div className="space-y-2">
                    <SkeletonBlock className="h-3 w-28" />
                    <SkeletonBlock className="h-5 w-40" />
                    <SkeletonBlock className="h-3.5 w-44" />
                  </div>
                </div>
                <SkeletonBlock className="h-10 w-full rounded-[6px]" />
              </div>
              <div className="flex flex-col justify-between gap-4 p-5 lg:col-span-5">
                <div className="space-y-2">
                  <SkeletonBlock className="h-3 w-32" />
                  <SkeletonBlock className="h-9 w-24" />
                  <SkeletonBlock className="h-2.5 w-full rounded-full" />
                </div>
                <div className="flex gap-2">
                  <SkeletonBlock className="h-10 flex-1 rounded-[6px]" />
                  <SkeletonBlock className="h-10 flex-1 rounded-[6px]" />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

export function BookingsPageSkeleton({
  label = "Memuat sistem booking...",
}: {
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-6">
      <PageHeaderSkeleton hasAction />
      <MetricStripSkeleton count={4} />
      <div className="flex flex-wrap gap-2 border-b border-[#18324B]/14 pb-2.5">
        <SkeletonBlock className="h-8 w-28" />
        <SkeletonBlock className="h-8 w-40" />
        <SkeletonBlock className="h-8 w-32" />
      </div>
      <div className="space-y-3 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5">
        <SkeletonBlock className="h-3 w-52" />
        <SkeletonBlock className="h-10 w-full rounded-[6px]" />
        <div className="grid gap-3 pt-1 sm:grid-cols-3">
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
          <SkeletonBlock className="h-12 w-full" />
        </div>
      </div>
      <CardListSkeleton count={2} label="Memuat daftar trip tersedia..." />
    </SkeletonRegion>
  );
}

export function DetailPageSkeleton({
  label = "Memuat detail halaman...",
}: {
  label?: string;
}) {
  return (
    <SkeletonRegion label={label} className="space-y-6">
      <PageHeaderSkeleton hasAction={false} />
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-2 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-4 lg:col-span-3">
          <SkeletonBlock className="h-10 w-full rounded-[6px]" />
          <SkeletonBlock className="h-10 w-full rounded-[6px]" />
          <SkeletonBlock className="h-10 w-full rounded-[6px]" />
        </div>
        <div className="space-y-5 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5 sm:p-6 lg:col-span-9">
          <div className="space-y-2 border-b border-[#18324B]/12 pb-4">
            <SkeletonBlock className="h-5 w-48" />
            <SkeletonBlock className="h-4 w-72 max-w-full" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="space-y-1.5">
                <SkeletonBlock className="h-3 w-28" />
                <SkeletonBlock className="h-10 w-full rounded-[6px]" />
              </div>
            ))}
          </div>
          <div className="flex justify-end border-t border-[#18324B]/12 pt-4">
            <SkeletonBlock className="h-10 w-36 rounded-[6px]" />
          </div>
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function DetailPanelSkeleton({
  label = "Memuat detail...",
}: {
  label?: string;
}) {
  return (
    <SkeletonRegion
      label={label}
      className="space-y-5 rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4] p-5 sm:p-6"
    >
      <div className="space-y-2 border-b border-[#18324B]/12 pb-4">
        <div className="flex gap-2">
          <SkeletonBlock className="h-5 w-24" />
          <SkeletonBlock className="h-5 w-32" />
        </div>
        <SkeletonBlock className="h-6 w-56 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SkeletonBlock className="h-20 w-full" />
        <SkeletonBlock className="h-20 w-full" />
        <SkeletonBlock className="h-16 w-full" />
        <SkeletonBlock className="h-16 w-full" />
      </div>
      <SkeletonBlock className="h-24 w-full" />
    </SkeletonRegion>
  );
}

export function WorkspaceSkeleton({
  variant = "company",
  label = "Memuat ruang kerja Nexus Load...",
}: {
  variant?: "company" | "admin" | "driver";
  label?: string;
}) {
  const navCount = variant === "company" ? 7 : variant === "admin" ? 4 : 3;

  return (
    <SkeletonRegion
      label={label}
      className="flex min-h-screen flex-1 bg-[#F4F1E8] font-sans text-[#18324B]"
    >
      {/* Desktop sidebar rail */}
      <aside
        aria-hidden="true"
        className="hidden w-64 shrink-0 flex-col border-r border-[#102336] bg-[#18324B] lg:flex"
      >
        <div className="flex h-16 items-center gap-2.5 border-b border-[#F4F1E8]/12 px-4">
          <SkeletonBlock tone="dark" className="h-7 w-7 shrink-0 rounded-[5px]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonBlock tone="dark" className="h-3.5 w-24" />
            <SkeletonBlock tone="dark" className="h-2.5 w-32" />
          </div>
        </div>
        <div className="flex-1 space-y-2.5 px-3 py-5">
          {Array.from({ length: navCount }).map((_, idx) => (
            <SkeletonBlock key={idx} tone="dark" className="h-9 w-full rounded-[4px]" />
          ))}
        </div>
        <div className="border-t border-[#F4F1E8]/12 p-3">
          <SkeletonBlock tone="dark" className="h-14 w-full rounded-[4px]" />
        </div>
      </aside>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          aria-hidden="true"
          className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#18324B]/15 bg-[#FBF9F4] px-4 sm:px-6 lg:px-8"
        >
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-10 w-10 rounded-[6px] lg:hidden" />
            <SkeletonBlock className="h-4 w-36 sm:w-48" />
          </div>
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="hidden h-7 w-28 md:block" />
            <SkeletonBlock className="h-10 w-10 rounded-[6px]" />
            <SkeletonBlock className="h-10 w-24 rounded-[6px] sm:w-32" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {variant === "driver" ? (
            <div className="space-y-6">
              <PageHeaderSkeleton hasAction={false} />
              <CardListSkeleton count={3} label="Memuat daftar tugas..." />
            </div>
          ) : (
            <DashboardSkeleton label={label} />
          )}
        </main>
      </div>
    </SkeletonRegion>
  );
}

export function AuthPageSkeleton() {
  return (
    <SkeletonRegion
      label="Memuat formulir autentikasi..."
      className="space-y-5"
    >
      <div className="space-y-2">
        <SkeletonBlock className="h-3 w-28" />
        <SkeletonBlock className="h-8 w-56" />
        <SkeletonBlock className="h-4 w-full max-w-sm" />
      </div>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <SkeletonBlock className="h-3.5 w-32" />
          <SkeletonBlock className="h-11 w-full rounded-[6px]" />
        </div>
        <div className="space-y-1.5">
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-11 w-full rounded-[6px]" />
        </div>
        <SkeletonBlock className="h-11 w-full rounded-[6px]" />
      </div>
    </SkeletonRegion>
  );
}
