"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchCompanyShipments,
  type ShipmentRecord,
} from "@/lib/api/shipments";
import {
  acceptBookingRequest,
  cancelBookingRequest,
  createBookingRequest,
  fetchAvailableTripsForShipment,
  fetchCompanyBookings,
  formatBookingDateTime,
  rejectBookingRequest,
  type AvailableTripRecord,
  type BookingRecord,
  type BookingsListData,
} from "@/lib/api/bookings";
import { BookingStatusBadge } from "@/components/BookingStatusBadge";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import { TripStatusBadge } from "@/components/TripStatusBadge";

type BookingsTab = "search" | "incoming" | "outgoing";

type GateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      bookingsData: BookingsListData;
      openShipments: ShipmentRecord[];
    };

type ConfirmDialogState =
  | {
      kind: "create";
      shipment: ShipmentRecord;
      trip: AvailableTripRecord;
    }
  | {
      kind: "accept" | "reject" | "cancel";
      booking: BookingRecord;
    };

export function BookingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialShipmentIdParam = searchParams.get("shipmentRequestId") ?? "";
  const initialTabParam = searchParams.get("tab");

  const [gateState, setGateState] = useState<GateState>({ status: "loading" });
  const [activeTab, setActiveTab] = useState<BookingsTab>(() => {
    if (
      initialTabParam === "incoming" ||
      initialTabParam === "outgoing" ||
      initialTabParam === "search"
    ) {
      return initialTabParam;
    }
    return "search";
  });

  const [selectedShipmentId, setSelectedShipmentId] = useState(
    initialShipmentIdParam
  );
  const [availableTrips, setAvailableTrips] = useState<AvailableTripRecord[]>(
    []
  );
  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsError, setTripsError] = useState("");

  const [incomingStatusFilter, setIncomingStatusFilter] = useState("");
  const [outgoingStatusFilter, setOutgoingStatusFilter] = useState("");
  const [detailBooking, setDetailBooking] = useState<BookingRecord | null>(
    null
  );

  const [confirmDialog, setConfirmDialog] =
    useState<ConfirmDialogState | null>(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const loadTripsForShipment = useCallback(
    async (shipmentId: string, signal?: AbortSignal) => {
      if (!shipmentId) {
        setAvailableTrips([]);
        setTripsError("");
        setTripsLoading(false);
        return;
      }

      const res = await fetchAvailableTripsForShipment(shipmentId, signal);
      if (signal?.aborted) return;

      setTripsLoading(false);
      if (!res.ok) {
        setAvailableTrips([]);
        setTripsError(res.message);
        return;
      }

      setTripsError("");
      setAvailableTrips(res.data.available_trips);
    },
    []
  );

  const loadWorkspace = useCallback(
    async (preferredShipmentId?: string, signal?: AbortSignal) => {
      const [bookingsRes, shipmentsRes] = await Promise.all([
        fetchCompanyBookings({ role: "all" }, signal),
        fetchCompanyShipments({ status: "open", limit: 100 }, signal),
      ]);

      if (signal?.aborted) return;

      if (!bookingsRes.ok) {
        if (bookingsRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (bookingsRes.code === "COMPANY_PROFILE_REQUIRED") {
          setGateState({ status: "needs_onboarding" });
          return;
        }
        setGateState({ status: "error", message: bookingsRes.message });
        return;
      }

      const openShipments = shipmentsRes.ok ? shipmentsRes.data.shipments : [];
      setGateState({
        status: "ready",
        bookingsData: bookingsRes.data,
        openShipments,
      });

      const targetShipmentId =
        preferredShipmentId &&
        openShipments.some((s) => s.id === preferredShipmentId)
          ? preferredShipmentId
          : openShipments[0]?.id ?? "";

      setSelectedShipmentId(targetShipmentId);
      if (targetShipmentId) {
        setTripsLoading(true);
        await loadTripsForShipment(targetShipmentId, signal);
      } else {
        setAvailableTrips([]);
        setTripsError("");
      }
    },
    [router, loadTripsForShipment]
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
            "Halaman Booking System hanya tersedia untuk akun Company.",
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

      loadWorkspace(initialShipmentIdParam, controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router, loadWorkspace, initialShipmentIdParam]);

  async function handleSelectShipment(shipmentId: string) {
    setSelectedShipmentId(shipmentId);
    setActionFeedback(null);
    setTripsLoading(true);
    setTripsError("");
    await loadTripsForShipment(shipmentId);
  }

  async function handleConfirmAction() {
    if (!confirmDialog) return;
    setActionSubmitting(true);
    setActionFeedback(null);

    if (confirmDialog.kind === "create") {
      const res = await createBookingRequest(
        confirmDialog.shipment.id,
        confirmDialog.trip.id
      );
      setActionSubmitting(false);
      setConfirmDialog(null);

      if (!res.ok) {
        setActionFeedback({ type: "error", message: res.message });
        return;
      }

      setActionFeedback({
        type: "success",
        message:
          "Permintaan booking berhasil dikirim dengan status pending. Pantau statusnya di tab Booking Saya.",
      });
      await loadWorkspace(confirmDialog.shipment.id);
      return;
    }

    const bookingId = confirmDialog.booking.id;
    const res =
      confirmDialog.kind === "accept"
        ? await acceptBookingRequest(bookingId)
        : confirmDialog.kind === "reject"
        ? await rejectBookingRequest(bookingId)
        : await cancelBookingRequest(bookingId);

    setActionSubmitting(false);
    setConfirmDialog(null);

    if (!res.ok) {
      setActionFeedback({ type: "error", message: res.message });
      return;
    }

    const successText =
      confirmDialog.kind === "accept"
        ? "Booking berhasil diterima! Status shipment kini matched dan booking pending lain pada shipment ini otomatis dibatalkan."
        : confirmDialog.kind === "reject"
        ? "Permintaan booking telah ditolak."
        : "Booking berhasil dibatalkan.";

    setActionFeedback({ type: "success", message: successText });
    setDetailBooking((prev) =>
      prev && prev.id === res.data.booking.id ? res.data.booking : prev
    );
    await loadWorkspace(selectedShipmentId);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    await logoutUser();
    router.replace("/login");
  }

  if (gateState.status === "loading") {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="h-6 w-52 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          <div className="mt-6 grid gap-4 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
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
            Lengkapi profil perusahaan Anda sebelum mencari trip atau mengelola
            booking pengiriman.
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
              : "Gagal Memuat Data Booking"}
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

  const { bookingsData, openShipments } = gateState;
  const selectedShipment =
    openShipments.find((s) => s.id === selectedShipmentId) ?? null;

  const incomingBookings = bookingsData.bookings
    .filter((b) => b.role_for_current_company === "provider")
    .filter((b) =>
      incomingStatusFilter ? b.status === incomingStatusFilter : true
    );

  const outgoingBookings = bookingsData.bookings
    .filter((b) => b.role_for_current_company === "requester")
    .filter((b) =>
      outgoingStatusFilter ? b.status === outgoingStatusFilter : true
    );

  function canCancelBookingRecord(booking: BookingRecord): boolean {
    if (booking.status === "pending") {
      return booking.role_for_current_company === "requester";
    }
    if (booking.status === "confirmed") {
      return booking.trip?.status === "scheduled";
    }
    return false;
  }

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
              Booking System
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Booking Kapasitas — {bookingsData.company.name}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Cocokkan permintaan pengiriman dengan trip terjadwal penyedia armada,
            atau tinjau permintaan booking yang masuk ke trip perusahaan Anda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/dashboard/shipments"
            className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300"
          >
            Permintaan Pengiriman
          </Link>
          <Link
            href="/dashboard"
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Dashboard
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {isLoggingOut ? "Keluar..." : "Keluar"}
          </button>
        </div>
      </header>

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm dark:border-amber-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
            Permintaan Masuk (Pending)
          </p>
          <p className="mt-1.5 text-2xl font-bold text-amber-700 dark:text-amber-300">
            {bookingsData.summary.incoming_pending}
          </p>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm dark:border-blue-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            Booking Keluar (Pending)
          </p>
          <p className="mt-1.5 text-2xl font-bold text-blue-700 dark:text-blue-300">
            {bookingsData.summary.outgoing_pending}
          </p>
        </div>
        <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Confirmed & In Progress
          </p>
          <p className="mt-1.5 text-2xl font-bold text-indigo-700 dark:text-indigo-300">
            {bookingsData.summary.confirmed + bookingsData.summary.in_progress}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900">
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Completed
          </p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300">
            {bookingsData.summary.completed}
          </p>
        </div>
      </section>

      {actionFeedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-sm ${
            actionFeedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          }`}
        >
          {actionFeedback.message}
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="flex flex-wrap gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => setActiveTab("search")}
          className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "search"
              ? "bg-blue-600 text-white"
              : "bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800"
          }`}
        >
          Cari Trip ({openShipments.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("incoming")}
          className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "incoming"
              ? "bg-blue-600 text-white"
              : "bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800"
          }`}
        >
          Permintaan Masuk ({bookingsData.summary.incoming_pending} pending)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("outgoing")}
          className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "outgoing"
              ? "bg-blue-600 text-white"
              : "bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-800"
          }`}
        >
          Booking Saya ({bookingsData.summary.outgoing_total})
        </button>
      </nav>

      {/* TAB A: Cari Trip */}
      {activeTab === "search" && (
        <section className="space-y-5">
          {openShipments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
              <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Belum ada permintaan pengiriman berstatus Open.
              </p>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                Buat permintaan pengiriman terlebih dahulu agar sistem dapat
                mencari trip penyedia armada yang sesuai.
              </p>
              <div className="mt-5">
                <Link
                  href="/dashboard/shipments"
                  className="inline-flex rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  Buat Permintaan Pengiriman
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Selector Shipment */}
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Pilih Shipment Open untuk Dicocokkan
                </label>
                <select
                  value={selectedShipmentId}
                  onChange={(e) => handleSelectShipment(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  {openShipments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.origin_location} → {s.destination_location} ·{" "}
                      {s.cargo_type} ({s.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                      {s.volume_m3} m³)
                    </option>
                  ))}
                </select>

                {selectedShipment && (
                  <div className="mt-3 grid gap-2 rounded-xl border border-zinc-200/80 bg-zinc-50 p-3.5 text-xs text-zinc-700 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Pickup:</span>{" "}
                      {formatBookingDateTime(
                        selectedShipment.pickup_scheduled_at
                      )}
                    </div>
                    <div>
                      <span className="text-zinc-500">Deadline:</span>{" "}
                      {formatBookingDateTime(
                        selectedShipment.delivery_deadline_at
                      )}
                    </div>
                    <div>
                      <span className="text-zinc-500">Armada dibutuhkan:</span>{" "}
                      {selectedShipment.required_vehicle_type || "Fleksibel"}
                    </div>
                  </div>
                )}
              </div>

              {/* Available Trips Result */}
              {tripsLoading ? (
                <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                  Mencari trip yang memenuhi kriteria rute, jadwal, dan sisa
                  kapasitas...
                </div>
              ) : tripsError ? (
                <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  {tripsError}
                </div>
              ) : availableTrips.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
                  <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Belum ada trip tersedia yang memenuhi kriteria shipment ini.
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Kriteria kecocokan: perusahaan penyedia terverifikasi, status
                    trip scheduled, rute asal & tujuan cocok, jadwal berada di
                    dalam jendela pickup-deadline, tipe kendaraan sesuai, dan
                    sisa kapasitas mencukupi.
                  </p>
                </div>
              ) : (
                <div className="grid gap-4">
                  {availableTrips.map((trip) => (
                    <article
                      key={trip.id}
                      className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800">
                              {trip.provider_company.name} (Verified)
                            </span>
                            <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                              {trip.vehicle.vehicle_type} ·{" "}
                              {trip.vehicle.plate_number}
                            </span>
                          </div>

                          <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                            {trip.origin_location} → {trip.destination_location}
                          </h2>

                          <div className="grid gap-2 text-xs text-zinc-600 sm:grid-cols-3 dark:text-zinc-400">
                            <div>
                              <span className="font-medium text-zinc-500">
                                Berangkat:
                              </span>{" "}
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                {formatBookingDateTime(
                                  trip.planned_departure_at
                                )}
                              </span>
                            </div>
                            <div>
                              <span className="font-medium text-zinc-500">
                                Estimasi Tiba:
                              </span>{" "}
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                {formatBookingDateTime(trip.planned_arrival_at)}
                              </span>
                            </div>
                            <div>
                              <span className="font-medium text-zinc-500">
                                Sisa Kapasitas:
                              </span>{" "}
                              <span className="font-semibold text-blue-700 dark:text-blue-300">
                                {trip.remaining_weight_kg.toLocaleString(
                                  "id-ID"
                                )}{" "}
                                kg · {trip.remaining_volume_m3} m³
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {trip.already_requested_pending ? (
                            <span className="inline-flex rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                              Sudah Diajukan (Pending)
                            </span>
                          ) : (
                            selectedShipment && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDialog({
                                    kind: "create",
                                    shipment: selectedShipment,
                                    trip,
                                  })
                                }
                                className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                              >
                                Ajukan Booking
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB B: Permintaan Masuk (Provider) */}
      {activeTab === "incoming" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Permintaan booking yang masuk ke trip milik perusahaan Anda
              (diurutkan dengan status <strong>pending</strong> terlebih dahulu).
            </p>
            <select
              value={incomingStatusFilter}
              onChange={(e) => setIncomingStatusFilter(e.target.value)}
              aria-label="Filter status permintaan masuk"
              className="rounded-xl border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {incomingBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
              Belum ada permintaan booking masuk sesuai filter ini.
            </div>
          ) : (
            <div className="grid gap-4">
              {incomingBookings.map((booking) => (
                <article
                  key={booking.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <BookingStatusBadge status={booking.status} />
                        {booking.requester_company && (
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                            Requester: {booking.requester_company.name}
                          </span>
                        )}
                        {booking.shipment && (
                          <ShipmentStatusBadge status={booking.shipment.status} />
                        )}
                      </div>

                      <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                        {booking.shipment?.origin_location} →{" "}
                        {booking.shipment?.destination_location}
                      </h2>

                      <div className="grid gap-2 text-xs text-zinc-600 sm:grid-cols-3 dark:text-zinc-400">
                        <div>
                          <span className="font-medium text-zinc-500">
                            Kapasitas Diminta:
                          </span>{" "}
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {booking.allocated_weight_kg.toLocaleString(
                              "id-ID"
                            )}{" "}
                            kg · {booking.allocated_volume_m3} m³
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Muatan:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {booking.shipment?.cargo_type}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Trip Armada:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {booking.trip?.plate_number} (
                            {booking.trip?.vehicle_type})
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      {booking.status === "pending" && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({ kind: "accept", booking })
                            }
                            className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
                          >
                            Terima
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({ kind: "reject", booking })
                            }
                            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                          >
                            Tolak
                          </button>
                        </>
                      )}
                      {booking.status === "confirmed" &&
                        canCancelBookingRecord(booking) && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({ kind: "cancel", booking })
                            }
                            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                          >
                            Batalkan
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setDetailBooking(booking)}
                        className="rounded-xl border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Detail
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB C: Booking Saya (Requester) */}
      {activeTab === "outgoing" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Seluruh booking yang diajukan oleh perusahaan Anda beserta riwayat
              statusnya.
            </p>
            <select
              value={outgoingStatusFilter}
              onChange={(e) => setOutgoingStatusFilter(e.target.value)}
              aria-label="Filter status booking saya"
              className="rounded-xl border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {outgoingBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
              Belum ada booking yang diajukan perusahaan Anda.
            </div>
          ) : (
            <div className="grid gap-4">
              {outgoingBookings.map((booking) => (
                <article
                  key={booking.id}
                  className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <BookingStatusBadge status={booking.status} />
                        {booking.provider_company && (
                          <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                            Provider: {booking.provider_company.name}
                          </span>
                        )}
                        {booking.trip && (
                          <TripStatusBadge status={booking.trip.status} />
                        )}
                      </div>

                      <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                        {booking.trip?.origin_location} →{" "}
                        {booking.trip?.destination_location}
                      </h2>

                      <div className="grid gap-2 text-xs text-zinc-600 sm:grid-cols-3 dark:text-zinc-400">
                        <div>
                          <span className="font-medium text-zinc-500">
                            Alokasi Muatan:
                          </span>{" "}
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {booking.allocated_weight_kg.toLocaleString(
                              "id-ID"
                            )}{" "}
                            kg · {booking.allocated_volume_m3} m³
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Berangkat Trip:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {formatBookingDateTime(
                              booking.trip?.planned_departure_at
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-zinc-500">
                            Diajukan Pada:
                          </span>{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {formatBookingDateTime(booking.created_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      {canCancelBookingRecord(booking) && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({ kind: "cancel", booking })
                          }
                          className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                        >
                          Batalkan
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailBooking(booking)}
                        className="rounded-xl border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        Detail
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Confirmation Dialog */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {confirmDialog.kind === "create"
                ? "Konfirmasi Permintaan Booking"
                : confirmDialog.kind === "accept"
                ? "Konfirmasi Terima Booking"
                : confirmDialog.kind === "reject"
                ? "Konfirmasi Tolak Booking"
                : "Konfirmasi Pembatalan Booking"}
            </h2>

            {confirmDialog.kind === "create" ? (
              <div className="mt-3 space-y-3 text-xs text-zinc-600 dark:text-zinc-400">
                <p>
                  Anda akan mengajukan permintaan booking penuh dengan detail
                  berikut:
                </p>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-1.5 dark:border-zinc-800 dark:bg-zinc-800/40">
                  <p>
                    <strong className="text-zinc-900 dark:text-zinc-100">
                      Shipment:
                    </strong>{" "}
                    {confirmDialog.shipment.origin_location} →{" "}
                    {confirmDialog.shipment.destination_location} (
                    {confirmDialog.shipment.cargo_type},{" "}
                    {confirmDialog.shipment.weight_kg.toLocaleString("id-ID")}{" "}
                    kg · {confirmDialog.shipment.volume_m3} m³)
                  </p>
                  <p>
                    <strong className="text-zinc-900 dark:text-zinc-100">
                      Trip Provider:
                    </strong>{" "}
                    {confirmDialog.trip.provider_company.name} —{" "}
                    {confirmDialog.trip.vehicle.vehicle_type} (
                    {confirmDialog.trip.vehicle.plate_number})
                  </p>
                  <p>
                    <strong className="text-zinc-900 dark:text-zinc-100">
                      Jadwal Trip:
                    </strong>{" "}
                    {formatBookingDateTime(
                      confirmDialog.trip.planned_departure_at
                    )}{" "}
                    →{" "}
                    {formatBookingDateTime(
                      confirmDialog.trip.planned_arrival_at
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
                <p>
                  {confirmDialog.kind === "accept"
                    ? "Menerima booking akan mengonfirmasi alokasi kapasitas trip, mengubah status shipment menjadi matched, dan otomatis membatalkan permintaan pending lain pada shipment yang sama."
                    : confirmDialog.kind === "reject"
                    ? "Menolak booking ini akan mengubah statusnya menjadi rejected dan memberi tahu pihak requester."
                    : confirmDialog.booking.status === "confirmed"
                    ? "Membatalkan booking confirmed sebelum trip dimulai akan mengembalikan kapasitas trip dan mengubah status shipment kembali ke open."
                    : "Membatalkan permintaan booking pending ini tidak dapat diurungkan."}
                </p>
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-800/40">
                  Rute: {confirmDialog.booking.shipment?.origin_location} →{" "}
                  {confirmDialog.booking.shipment?.destination_location} (
                  {confirmDialog.booking.allocated_weight_kg.toLocaleString(
                    "id-ID"
                  )}{" "}
                  kg · {confirmDialog.booking.allocated_volume_m3} m³)
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={() => setConfirmDialog(null)}
                className="rounded-xl border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={handleConfirmAction}
                className={`rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 ${
                  confirmDialog.kind === "reject" ||
                  confirmDialog.kind === "cancel"
                    ? "bg-red-600 hover:bg-red-700"
                    : confirmDialog.kind === "accept"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                {actionSubmitting
                  ? "Memproses..."
                  : confirmDialog.kind === "create"
                  ? "Ya, Ajukan Booking"
                  : confirmDialog.kind === "accept"
                  ? "Ya, Terima Booking"
                  : confirmDialog.kind === "reject"
                  ? "Ya, Tolak Booking"
                  : "Ya, Batalkan Booking"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <BookingStatusBadge status={detailBooking.status} />
                  <span className="font-mono text-xs text-zinc-500">
                    #{detailBooking.id.slice(0, 8)}
                  </span>
                </div>
                <h2 className="mt-1.5 text-xl font-bold text-zinc-950 dark:text-zinc-50">
                  {detailBooking.trip?.origin_location} →{" "}
                  {detailBooking.trip?.destination_location}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailBooking(null)}
                className="rounded-lg px-2.5 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 grid gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-1.5 dark:border-zinc-800 dark:bg-zinc-800/40">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Informasi Shipment
                </p>
                <p>Requester: {detailBooking.requester_company?.name}</p>
                <p>Jenis Barang: {detailBooking.shipment?.cargo_type}</p>
                <p>
                  Alokasi: {detailBooking.allocated_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                  {detailBooking.allocated_volume_m3} m³
                </p>
                <p>
                  Pickup:{" "}
                  {formatBookingDateTime(
                    detailBooking.shipment?.pickup_scheduled_at
                  )}
                </p>
                <p>
                  Deadline:{" "}
                  {formatBookingDateTime(
                    detailBooking.shipment?.delivery_deadline_at
                  )}
                </p>
                {detailBooking.shipment?.notes && (
                  <p>Catatan: {detailBooking.shipment.notes}</p>
                )}
              </div>

              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-1.5 dark:border-zinc-800 dark:bg-zinc-800/40">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Informasi Trip & Provider
                </p>
                <p>Provider: {detailBooking.provider_company?.name}</p>
                <p>
                  Armada: {detailBooking.trip?.plate_number} (
                  {detailBooking.trip?.vehicle_type})
                </p>
                <p>Status Trip: {detailBooking.trip?.status}</p>
                <p>
                  Rencana Berangkat:{" "}
                  {formatBookingDateTime(
                    detailBooking.trip?.planned_departure_at
                  )}
                </p>
                <p>
                  Rencana Tiba:{" "}
                  {formatBookingDateTime(detailBooking.trip?.planned_arrival_at)}
                </p>
                {detailBooking.agreed_at && (
                  <p>
                    Dikonfirmasi Pada:{" "}
                    {formatBookingDateTime(detailBooking.agreed_at)}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailBooking(null)}
                className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
