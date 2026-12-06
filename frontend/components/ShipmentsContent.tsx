"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchCompanyShipments,
  formatShipmentDateTime,
  type ShipmentRecord,
  type ShipmentsListData,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import { ShipmentFormModal } from "@/components/ShipmentFormModal";
import { ShipmentDetailModal } from "@/components/ShipmentDetailModal";

type ShipmentsGateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; data: ShipmentsListData };

export function ShipmentsContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<ShipmentsGateState>({
    status: "loading",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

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

      loadShipments("", "", 1, controller.signal);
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

  async function handleLogout() {
    setIsLoggingOut(true);
    await logoutUser();
    router.replace("/login");
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    refreshShipments(searchQuery, statusFilter, 1);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    setPage(1);
    refreshShipments(searchQuery, nextStatus, 1);
  }

  function handleResetFilters() {
    setSearchQuery("");
    setStatusFilter("");
    setPage(1);
    refreshShipments("", "", 1);
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    refreshShipments(searchQuery, statusFilter, nextPage);
  }

  if (gateState.status === "loading") {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="h-6 w-52 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          <div className="mt-6 grid gap-4 sm:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/60"
              />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            Profil Perusahaan Belum Lengkap
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Lengkapi profil perusahaan Anda terlebih dahulu sebelum membuat
            permintaan pengiriman barang.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/onboarding/company"
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Lengkapi Profil Perusahaan
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-red-200 bg-white p-8 shadow-sm dark:border-red-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            {gateState.status === "forbidden"
              ? "Akses Ditolak"
              : "Gagal Memuat Permintaan Pengiriman"}
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {gateState.message}
          </p>
          <div className="mt-6">
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const { data } = gateState;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Link
              href="/dashboard"
              className="hover:text-blue-600 dark:hover:text-blue-400"
            >
              Dashboard
            </Link>
            <span>/</span>
            <span className="text-zinc-900 dark:text-zinc-100">
              Permintaan Pengiriman
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Permintaan Pengiriman — {data.company.name}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Ajukan dan kelola kebutuhan pengiriman muatan perusahaan Anda untuk
            dipasangkan dengan kapasitas armada tersedia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", shipment: null })
            }
            className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            + Buat Permintaan
          </button>
          <Link
            href="/dashboard"
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Dashboard
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {isLoggingOut ? "Keluar..." : "Keluar"}
          </button>
        </div>
      </header>

      {/* Summary Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Total Permintaan
          </p>
          <p className="mt-1.5 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
            {data.summary.total}
          </p>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm dark:border-blue-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            Open
          </p>
          <p className="mt-1.5 text-2xl font-bold text-blue-700 dark:text-blue-300">
            {data.summary.open}
          </p>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Matched
          </p>
          <p className="mt-1.5 text-2xl font-bold text-indigo-700 dark:text-indigo-300">
            {data.summary.matched}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm dark:border-amber-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
            In Transit
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-300">
            {data.summary.in_transit}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900 sm:col-span-1">
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Completed
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
            {data.summary.completed}
          </p>
        </div>
      </section>

      {/* Filters */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari lokasi asal atau tujuan pengiriman..."
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={isRefreshing}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Cari Lokasi
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value)}
              aria-label="Filter status permintaan pengiriman"
              className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="open">Open</option>
              <option value="matched">Matched</option>
              <option value="in_transit">In Transit</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>

            {(searchQuery || statusFilter) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Shipments List */}
      <section className="space-y-3">
        {data.shipments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
            <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {searchQuery || statusFilter
                ? "Tidak ada permintaan pengiriman yang cocok dengan filter Anda."
                : "Belum ada permintaan pengiriman."}
            </p>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Buat permintaan pengiriman baru untuk mencantumkan rute, jenis
              muatan, dan jadwal pickup Anda.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={() =>
                  setFormModalState({
                    open: true,
                    mode: "create",
                    shipment: null,
                  })
                }
                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                Buat Permintaan Pertama
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            {data.shipments.map((shipment) => {
              const canEdit =
                shipment.status === "open" && !shipment.has_active_booking;
              return (
                <article
                  key={shipment.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm transition hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ShipmentStatusBadge status={shipment.status} />
                        <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {shipment.cargo_type}
                        </span>
                        {shipment.required_vehicle_type && (
                          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                            Armada: {shipment.required_vehicle_type}
                          </span>
                        )}
                      </div>

                      <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                        {shipment.origin_location} →{" "}
                        {shipment.destination_location}
                      </h2>

                      <div className="grid gap-2 text-xs text-zinc-600 dark:text-zinc-400 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                          <span className="font-medium text-zinc-500">
                            Muatan:
                          </span>{" "}
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                            {shipment.volume_m3} m³
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Pickup:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {formatShipmentDateTime(
                              shipment.pickup_scheduled_at
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Deadline:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {formatShipmentDateTime(
                              shipment.delivery_deadline_at
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      {shipment.status === "open" && (
                        <Link
                          href={`/dashboard/bookings?shipmentRequestId=${shipment.id}&tab=search`}
                          className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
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
                          className="rounded-xl border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailShipment(shipment)}
                        className="rounded-xl bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                      >
                        Detail
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {data.pagination.total_pages > 1 && (
          <div className="flex items-center justify-between rounded-2xl border border-zinc-200 bg-white px-5 py-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Halaman {data.pagination.page} dari {data.pagination.total_pages}{" "}
              ({data.pagination.total_items} permintaan)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.pagination.page <= 1 || isRefreshing}
                onClick={() => handlePageChange(data.pagination.page - 1)}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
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
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-700 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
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
            refreshShipments(searchQuery, statusFilter, page);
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
            refreshShipments(searchQuery, statusFilter, page);
          }}
        />
      )}
    </main>
  );
}
