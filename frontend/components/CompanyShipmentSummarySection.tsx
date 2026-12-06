"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  fetchCompanyShipments,
  formatShipmentDateTime,
  type ShipmentsListData,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";

type SummarySectionState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ShipmentsListData };

export function CompanyShipmentSummarySection() {
  const [state, setState] = useState<SummarySectionState>({
    status: "loading",
  });

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCompanyShipments({ page: 1, limit: 3 }, controller.signal).then(
      (res) => {
        if (!active || controller.signal.aborted) return;
        if (!res.ok) {
          setState({ status: "error", message: res.message });
          return;
        }
        setState({ status: "ready", data: res.data });
      }
    );

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Ringkasan Permintaan Pengiriman Terbaru
          </h2>
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
            Pantau status permintaan pengiriman muatan milik perusahaan Anda.
          </p>
        </div>

        <Link
          href="/dashboard/shipments"
          className="inline-flex items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
        >
          Kelola Permintaan Pengiriman
        </Link>
      </div>

      {state.status === "loading" ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/70"
            />
          ))}
        </div>
      ) : state.status === "error" ? (
        <p className="mt-4 text-xs text-rose-600 dark:text-rose-400">
          {state.message}
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
              <p className="text-[11px] font-medium text-zinc-500">Total</p>
              <p className="mt-1 text-lg font-bold text-zinc-950 dark:text-zinc-50">
                {state.data.summary.total}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
              <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                Open
              </p>
              <p className="mt-1 text-lg font-bold text-blue-700 dark:text-blue-300">
                {state.data.summary.open}
              </p>
            </div>
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3 dark:border-indigo-900/50 dark:bg-indigo-950/20">
              <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                Matched
              </p>
              <p className="mt-1 text-lg font-bold text-indigo-700 dark:text-indigo-300">
                {state.data.summary.matched}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                In Transit
              </p>
              <p className="mt-1 text-lg font-bold text-amber-700 dark:text-amber-300">
                {state.data.summary.in_transit}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20 sm:col-span-1">
              <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                Completed
              </p>
              <p className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">
                {state.data.summary.completed}
              </p>
            </div>
          </div>

          {state.data.shipments.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Belum ada permintaan pengiriman terbaru.
            </div>
          ) : (
            <div className="space-y-2">
              {state.data.shipments.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-xl border border-zinc-200/80 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <ShipmentStatusBadge status={item.status} />
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {item.origin_location} → {item.destination_location}
                    </span>
                    <span className="text-zinc-500 dark:text-zinc-400">
                      ({item.cargo_type})
                    </span>
                  </div>
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Pickup: {formatShipmentDateTime(item.pickup_scheduled_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
