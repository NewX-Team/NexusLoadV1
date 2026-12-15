"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PackageCheck, Plus, Search } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
import {
  fetchCompanyShipmentDetail,
  fetchCompanyShipments,
  formatShipmentDateTime,
  type ShipmentRecord,
  type ShipmentsListData,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import { ShipmentFormModal } from "@/components/ShipmentFormModal";
import { ShipmentDetailModal } from "@/components/ShipmentDetailModal";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consoleAccentBtnClass,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const SHIPMENT_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "open", label: "Open" },
  { value: "matched", label: "Matched" },
  { value: "in_transit", label: "In Transit" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

type ShipmentsGateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; data: ShipmentsListData };

export function ShipmentsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const deepLinkShipmentId = searchParams.get("shipmentId") ?? "";
  const handledDeepLinkIdRef = useRef<string | null>(null);

  const [gateState, setGateState] = useState<ShipmentsGateState>({
    status: "loading",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deepLinkNotice, setDeepLinkNotice] = useState("");

  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    shipment: ShipmentRecord | null;
  }>({ open: false, mode: "create", shipment: null });

  const [detailShipment, setDetailShipment] = useState<ShipmentRecord | null>(
    null
  );

  const loadShipments = useCallback(
    async (
      search: string,
      status: string,
      targetPage: number,
      signal?: AbortSignal
    ) => {
      const res = await fetchCompanyShipments(
        { search, status, page: targetPage, limit: 12 },
        signal
      );

      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (res.code === "COMPANY_PROFILE_REQUIRED") {
          setGateState({ status: "needs_onboarding" });
          return;
        }
        setGateState({ status: "error", message: res.message });
        return;
      }

      setGateState({ status: "ready", data: res.data });
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((meRes) => {
      if (!active || controller.signal.aborted) return;

      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          router.replace("/login");
          return;
        }
        setGateState({ status: "error", message: meRes.message });
        return;
      }

      if (meRes.data.user.account_type !== "company") {
        setGateState({
          status: "forbidden",
          message:
            "Halaman Permintaan Pengiriman hanya tersedia untuk akun Company.",
        });
        return;
      }

      if (
        meRes.data.profile_status === "company_profile_incomplete" ||
        !meRes.data.company_membership
      ) {
        setGateState({ status: "needs_onboarding" });
        return;
      }

      void loadShipments("", "", 1, controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router, loadShipments]);

  async function refreshShipments(
    nextSearch = searchQuery,
    nextStatus = statusFilter,
    nextPage = page
  ) {
    setIsRefreshing(true);
    await loadShipments(nextSearch, nextStatus, nextPage);
    setIsRefreshing(false);
  }

  useEffect(() => {
    if (!deepLinkShipmentId) {
      handledDeepLinkIdRef.current = null;
      return;
    }

    if (gateState.status !== "ready") return;
    if (handledDeepLinkIdRef.current === deepLinkShipmentId) return;

    handledDeepLinkIdRef.current = deepLinkShipmentId;

    let active = true;
    const controller = new AbortController();

    fetchCompanyShipmentDetail(deepLinkShipmentId, controller.signal).then(
      (res) => {
        if (!active || controller.signal.aborted) return;
        if (res.ok) {
          setDeepLinkNotice("");
          setDetailShipment(res.data.shipment);
        } else {
          setDeepLinkNotice(
            res.message ||
              "Permintaan pengiriman yang dirujuk notifikasi tidak ditemukan."
          );
        }
        router.replace("/dashboard/shipments", { scroll: false });
      }
    );

    return () => {
      active = false;
      controller.abort();
    };
  }, [deepLinkShipmentId, gateState.status, router]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    void refreshShipments(searchQuery, statusFilter, 1);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    setPage(1);
    void refreshShipments(searchQuery, nextStatus, 1);
  }

  function handleResetFilters() {
    setSearchQuery("");
    setStatusFilter("");
    setPage(1);
    void refreshShipments("", "", 1);
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    void refreshShipments(searchQuery, statusFilter, nextPage);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat permintaan pengiriman...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Profil Perusahaan Belum Lengkap"
          description="Lengkapi profil perusahaan Anda terlebih dahulu sebelum membuat permintaan pengiriman barang."
          actions={
            <>
              <Link href="/onboarding/company" className={consoleAccentBtnClass}>
                Lengkapi Profil Perusahaan
              </Link>
              <Link href="/dashboard" className={consoleSecondaryBtnClass}>
                Kembali ke Dashboard
              </Link>
            </>
          }
        />
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="error"
          title={
            gateState.status === "forbidden"
              ? "Akses Ditolak"
              : "Gagal Memuat Permintaan Pengiriman"
          }
          description={gateState.message}
          actions={
            <Link href="/dashboard" className={consolePrimaryBtnClass}>
              Kembali ke Dashboard
            </Link>
          }
        />
      </div>
    );
  }

  const { data } = gateState;

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={data.company.name}
        title="Permintaan Pengiriman Muatan"
        description="Ajukan dan kelola kebutuhan pengiriman muatan perusahaan Anda untuk dipasangkan dengan kapasitas armada tersedia."
        actions={
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", shipment: null })
            }
            className={consoleAccentBtnClass}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Buat Permintaan
          </button>
        }
      />

      <ConsoleMetricStrip
        items={[
          { label: "Total Permintaan", value: data.summary.total },
          { label: "Open", value: data.summary.open, accent: "navy" },
          { label: "Matched", value: data.summary.matched, accent: "navy" },
          {
            label: "In Transit",
            value: data.summary.in_transit,
            accent: data.summary.in_transit > 0 ? "terracotta" : "default",
          },
          { label: "Completed", value: data.summary.completed, accent: "navy" },
        ]}
      />

      {deepLinkNotice && (
        <ConsoleAlert tone="error" className="flex items-center justify-between gap-3">
          <span>{deepLinkNotice}</span>
          <button
            type="button"
            onClick={() => setDeepLinkNotice("")}
            className="shrink-0 cursor-pointer text-xs font-semibold underline"
          >
            Tutup
          </button>
        </ConsoleAlert>
      )}

      <section className={`${consolePanelClass} p-5`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#18324B]/45"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari lokasi asal atau tujuan pengiriman..."
                aria-label="Cari lokasi asal atau tujuan pengiriman"
                className={`${consoleInputClass} pl-9`}
              />
            </div>
            <button
              type="submit"
              disabled={isRefreshing}
              className={consolePrimaryBtnClass}
            >
              {isRefreshing ? "Mencari..." : "Cari Lokasi"}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <AppSelect
              value={statusFilter}
              onChange={(val) => handleStatusFilterChange(val)}
              ariaLabel="Filter status permintaan pengiriman"
              options={SHIPMENT_STATUS_OPTIONS}
              placeholder="Semua Status"
              className="sm:w-48"
              minMenuWidth={200}
            />

            {(searchQuery || statusFilter) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={consoleSecondaryBtnClass}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {data.shipments.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 px-6 py-10 text-center">
            <PackageCheck
              className="h-7 w-7 text-[#18324B]/45"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-[#18324B]">
              {searchQuery || statusFilter
                ? "Tidak ada permintaan pengiriman yang cocok dengan filter Anda."
                : "Belum ada permintaan pengiriman."}
            </p>
            <p className="mt-1 text-xs text-[#18324B]/65">
              Buat permintaan pengiriman baru untuk mencantumkan rute, jenis
              muatan, dan jadwal pickup Anda.
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={() =>
                  setFormModalState({
                    open: true,
                    mode: "create",
                    shipment: null,
                  })
                }
                className={consoleAccentBtnClass}
              >
                Buat Permintaan Pertama
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#18324B]/16 bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                  <th className="px-3 py-2.5">Rute & Muatan</th>
                  <th className="px-3 py-2.5">Berat / Volume</th>
                  <th className="px-3 py-2.5">Jadwal Pickup</th>
                  <th className="px-3 py-2.5">Deadline</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18324B]/12">
                {data.shipments.map((shipment) => {
                  const canEdit =
                    shipment.status === "open" && !shipment.has_active_booking;
                  return (
                    <tr
                      key={shipment.id}
                      className="align-top transition-colors hover:bg-[#ECE7DA]/45"
                    >
                      <td className="px-3 py-3.5">
                        <p className="font-semibold text-[#18324B]">
                          {shipment.origin_location} →{" "}
                          {shipment.destination_location}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/75 px-2 py-0.5 text-[11px] font-medium text-[#18324B]">
                            {shipment.cargo_type}
                          </span>
                          {shipment.required_vehicle_type && (
                            <span className="inline-flex rounded-[4px] border border-[#C8754D]/40 bg-[#C8754D]/12 px-2 py-0.5 text-[11px] font-medium text-[#8C3F19]">
                              Armada: {shipment.required_vehicle_type}
                            </span>
                          )}
                          {shipment.status === "open" &&
                            (shipment.interested_providers_count ?? 0) > 0 && (
                              <span className="inline-flex rounded-[4px] border border-[#C8754D]/55 bg-[#C8754D]/16 px-2 py-0.5 text-[11px] font-semibold text-[#8C3F19]">
                                Ada Perusahaan Berminat (
                                {shipment.interested_providers_count})
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-[#18324B]/85">
                        {shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                        {shipment.volume_m3} m³
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-[#18324B]/80">
                        {formatShipmentDateTime(shipment.pickup_scheduled_at)}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-[#18324B]/80">
                        {formatShipmentDateTime(shipment.delivery_deadline_at)}
                      </td>
                      <td className="px-3 py-3.5">
                        <ShipmentStatusBadge status={shipment.status} />
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          {shipment.status === "open" && (
                            <Link
                              href={`/dashboard/bookings?shipmentRequestId=${shipment.id}&tab=search`}
                              className="inline-flex min-h-11 items-center rounded-[6px] bg-[#C8754D] px-3 py-1.5 text-xs font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B3623B] sm:min-h-0"
                            >
                              Cari Trip
                            </Link>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormModalState({
                                  open: true,
                                  mode: "edit",
                                  shipment,
                                })
                              }
                              className="min-h-11 cursor-pointer rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-1.5 text-xs font-semibold text-[#18324B] transition-colors hover:bg-[#ECE7DA] sm:min-h-0"
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDetailShipment(shipment)}
                            className="min-h-11 cursor-pointer rounded-[6px] bg-[#18324B] px-3 py-1.5 text-xs font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] sm:min-h-0"
                          >
                            Detail
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.pagination.total_pages > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#18324B]/14 pt-4 text-sm">
            <span className="font-mono text-xs text-[#18324B]/68">
              Halaman {data.pagination.page} dari {data.pagination.total_pages}{" "}
              ({data.pagination.total_items} permintaan)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.pagination.page <= 1 || isRefreshing}
                onClick={() => handlePageChange(data.pagination.page - 1)}
                className={consoleSecondaryBtnClass}
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={
                  data.pagination.page >= data.pagination.total_pages ||
                  isRefreshing
                }
                onClick={() => handlePageChange(data.pagination.page + 1)}
                className={consoleSecondaryBtnClass}
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </section>

      {formModalState.open && (
        <ShipmentFormModal
          mode={formModalState.mode}
          initialShipment={formModalState.shipment}
          onClose={() =>
            setFormModalState({ open: false, mode: "create", shipment: null })
          }
          onSuccess={() => {
            setFormModalState({ open: false, mode: "create", shipment: null });
            void refreshShipments(searchQuery, statusFilter, page);
          }}
        />
      )}

      {detailShipment && (
        <ShipmentDetailModal
          shipmentId={detailShipment.id}
          initialShipment={detailShipment}
          onClose={() => setDetailShipment(null)}
          onEdit={(shipmentToEdit) => {
            setDetailShipment(null);
            setFormModalState({
              open: true,
              mode: "edit",
              shipment: shipmentToEdit,
            });
          }}
          onShipmentChanged={() => {
            void refreshShipments(searchQuery, statusFilter, page);
          }}
        />
      )}
    </div>
  );
}
