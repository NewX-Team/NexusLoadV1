"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  fetchCompanyShipments,
  formatShipmentDateTime,
  type ShipmentsListData,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import {
  ConsoleAlert,
  ConsoleMetricStrip,
  consolePanelClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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
    <section className={`${consolePanelClass} p-5 sm:p-6`}>
      <div className="flex flex-col gap-3 border-b border-[#18324B]/12 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-[#18324B]">
            Ringkasan Permintaan Pengiriman Terbaru
          </h2>
          <p className="mt-0.5 text-xs text-[#18324B]/70">
            Status permintaan pengiriman muatan milik perusahaan Anda.
          </p>
        </div>

        <Link
          href="/dashboard/shipments"
          className={`${consoleSecondaryBtnClass} min-h-9 px-3 py-1.5 text-xs`}
        >
          <span>Kelola Permintaan Pengiriman</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {state.status === "loading" ? (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-[6px] bg-[#ECE7DA]"
            />
          ))}
        </div>
      ) : state.status === "error" ? (
        <ConsoleAlert tone="error" className="mt-4">
          <span className="text-xs">{state.message}</span>
        </ConsoleAlert>
      ) : (
        <div className="mt-4 space-y-4">
          <ConsoleMetricStrip
            items={[
              { label: "Total", value: state.data.summary.total },
              { label: "Open", value: state.data.summary.open },
              { label: "Matched", value: state.data.summary.matched },
              {
                label: "In Transit",
                value: state.data.summary.in_transit,
                accent: "terracotta",
              },
              { label: "Completed", value: state.data.summary.completed },
            ]}
          />

          {state.data.shipments.length === 0 ? (
            <div className="rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 p-4 text-center text-xs text-[#18324B]/68">
              Belum ada permintaan pengiriman terbaru.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-[6px] border border-[#18324B]/14">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#18324B]/12 bg-[#F4F1E8] text-[11px] font-semibold uppercase tracking-wider text-[#18324B]/70">
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5">Rute &amp; Muatan</th>
                    <th className="px-3.5 py-2.5">Jadwal Pickup</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18324B]/10 bg-[#FBF9F4]">
                  {state.data.shipments.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-[#F4F1E8]/55"
                    >
                      <td className="px-3.5 py-2.5">
                        <ShipmentStatusBadge status={item.status} />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="font-semibold text-[#18324B]">
                          {item.origin_location} → {item.destination_location}
                        </span>{" "}
                        <span className="text-[#18324B]/65">
                          ({item.cargo_type})
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[#18324B]/75">
                        {formatShipmentDateTime(item.pickup_scheduled_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
