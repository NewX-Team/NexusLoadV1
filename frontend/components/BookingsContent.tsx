"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ClipboardCheck, Search } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
import {
  fetchCompanyShipments,
  type ShipmentRecord,
} from "@/lib/api/shipments";
import {
  acceptBookingRequest,
  cancelBookingRequest,
  createBookingRequest,
  fetchAvailableTripsForShipment,
  fetchCompanyBookingDetail,
  fetchCompanyBookings,
  formatBookingDateTime,
  rejectBookingRequest,
  type AvailableTripRecord,
  type BookingRecord,
  type BookingsListData,
} from "@/lib/api/bookings";
import { BookingDetailModal } from "@/components/BookingDetailModal";
import { BookingStatusBadge } from "@/components/BookingStatusBadge";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import { TripStatusBadge } from "@/components/TripStatusBadge";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const BOOKING_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
];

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
  const initialTripIdParam = searchParams.get("tripId") ?? "";
  const initialBookingIdParam = searchParams.get("bookingId") ?? "";
  const initialTabParam = searchParams.get("tab");
  const handledDeepLinkBookingIdRef = useRef<string | null>(null);
  const handledInitialTripRef = useRef<string | null>(null);
  const pendingTripIdRef = useRef(initialTripIdParam);

  useEffect(() => {
    if (
      initialTripIdParam &&
      handledInitialTripRef.current !== initialTripIdParam
    ) {
      pendingTripIdRef.current = initialTripIdParam;
    }
  }, [initialTripIdParam]);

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
  const [detailBookingTarget, setDetailBookingTarget] = useState<{
    id: string;
    initialBooking?: BookingRecord | null;
  } | null>(null);
  const [detailRefreshNonce, setDetailRefreshNonce] = useState(0);

  const [confirmDialog, setConfirmDialog] =
    useState<ConfirmDialogState | null>(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const loadTripsForShipment = useCallback(
    async (
      shipmentId: string,
      signal?: AbortSignal
    ): Promise<{ trips: AvailableTripRecord[]; error: string | null }> => {
      if (!shipmentId) {
        setAvailableTrips([]);
        setTripsError("");
        setTripsLoading(false);
        return { trips: [], error: null };
      }

      const res = await fetchAvailableTripsForShipment(shipmentId, signal);
      if (signal?.aborted) {
        return { trips: [], error: null };
      }

      setTripsLoading(false);
      if (!res.ok) {
        setAvailableTrips([]);
        setTripsError(res.message);
        return { trips: [], error: res.message };
      }

      setTripsError("");
      setAvailableTrips(res.data.available_trips);
      return { trips: res.data.available_trips, error: null };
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
        const { trips: loadedTrips, error: tripsLoadError } =
          await loadTripsForShipment(targetShipmentId, signal);
        if (signal?.aborted) return;

        const targetInitialTripId = pendingTripIdRef.current;
        if (
          targetInitialTripId &&
          handledInitialTripRef.current !== targetInitialTripId &&
          targetShipmentId === initialShipmentIdParam
        ) {
          handledInitialTripRef.current = targetInitialTripId;
          pendingTripIdRef.current = "";
          const matchedShipment =
            openShipments.find((s) => s.id === targetShipmentId) ?? null;
          const matchedTrip =
            loadedTrips.find((t) => t.id === targetInitialTripId) ?? null;

          if (matchedShipment && matchedTrip) {
            if (matchedTrip.already_requested_pending) {
              setActionFeedback({
                type: "error",
                message:
                  "Permintaan booking untuk trip balik ini sudah pernah diajukan dan masih berstatus pending.",
              });
            } else {
              setConfirmDialog({
                kind: "create",
                shipment: matchedShipment,
                trip: matchedTrip,
              });
            }
          } else if (!tripsLoadError) {
            setActionFeedback({
              type: "error",
              message:
                "Trip balik yang dipilih sudah tidak tersedia atau tidak memenuhi syarat booking shipment ini.",
            });
          }

          router.replace(
            `/dashboard/bookings?shipmentRequestId=${encodeURIComponent(
              targetShipmentId
            )}&tab=search`,
            { scroll: false }
          );
        }
      } else {
        setAvailableTrips([]);
        setTripsError("");
      }
    },
    [
      router,
      loadTripsForShipment,
      initialShipmentIdParam,
    ]
  );

  useEffect(() => {
    if (!initialBookingIdParam) {
      handledDeepLinkBookingIdRef.current = null;
      return;
    }

    if (gateState.status !== "ready") return;
    if (handledDeepLinkBookingIdRef.current === initialBookingIdParam) return;

    handledDeepLinkBookingIdRef.current = initialBookingIdParam;

    let active = true;
    const controller = new AbortController();

    fetchCompanyBookingDetail(initialBookingIdParam, controller.signal).then(
      (res) => {
        if (!active || controller.signal.aborted) return;

        if (!res.ok) {
          setActionFeedback({
            type: "error",
            message:
              res.message || "Detail booking dari notifikasi tidak ditemukan.",
          });
          router.replace("/dashboard/bookings", { scroll: false });
          return;
        }

        const loaded = res.data.booking;
        const resolvedTab: BookingsTab =
          initialTabParam === "incoming" ||
          initialTabParam === "outgoing" ||
          initialTabParam === "search"
            ? initialTabParam
            : loaded.role_for_current_company === "provider"
              ? "incoming"
              : "outgoing";

        setActiveTab(resolvedTab);
        setDetailBookingTarget({
          id: loaded.id,
          initialBooking: loaded,
        });
        router.replace(`/dashboard/bookings?tab=${resolvedTab}`, {
          scroll: false,
        });
      }
    );

    return () => {
      active = false;
      controller.abort();
    };
  }, [initialBookingIdParam, initialTabParam, gateState.status, router]);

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
          message: "Halaman Booking System hanya tersedia untuk akun Company.",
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

      void loadWorkspace(initialShipmentIdParam, controller.signal);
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

      setActiveTab("outgoing");
      setActionFeedback({
        type: "success",
        message:
          "Permintaan booking berhasil dikirim dengan status Menunggu Persetujuan (Pending). Kontak pengemudi tersedia setelah perusahaan penyedia menyetujui permintaan ini.",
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
    if (detailBookingTarget?.id === res.data.booking.id) {
      setDetailRefreshNonce((n) => n + 1);
    }
    await loadWorkspace(selectedShipmentId);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat sistem booking...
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
          description="Lengkapi profil perusahaan Anda sebelum mencari trip atau mengelola booking pengiriman."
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
              : "Gagal Memuat Data Booking"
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
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={bookingsData.company.name}
        title="Booking Kapasitas & Pencocokan Trip"
        description="Cocokkan permintaan pengiriman dengan trip terjadwal penyedia armada, atau tinjau permintaan booking yang masuk ke trip perusahaan Anda."
        actions={
          <Link href="/dashboard/shipments" className={consoleSecondaryBtnClass}>
            Permintaan Pengiriman
          </Link>
        }
      />

      <ConsoleMetricStrip
        items={[
          {
            label: "Permintaan Masuk (Pending)",
            value: bookingsData.summary.incoming_pending,
            accent:
              bookingsData.summary.incoming_pending > 0
                ? "terracotta"
                : "default",
          },
          {
            label: "Booking Keluar (Pending)",
            value: bookingsData.summary.outgoing_pending,
            accent: "navy",
          },
          {
            label: "Confirmed & In Progress",
            value:
              bookingsData.summary.confirmed + bookingsData.summary.in_progress,
            accent: "navy",
          },
          {
            label: "Completed",
            value: bookingsData.summary.completed,
            accent: "navy",
          },
        ]}
      />

      {actionFeedback && (
        <ConsoleAlert
          tone={actionFeedback.type === "success" ? "success" : "error"}
        >
          {actionFeedback.message}
        </ConsoleAlert>
      )}

      {/* Underline Navigation Tabs */}
      <nav
        aria-label="Tab manajemen booking"
        className="flex flex-wrap gap-1 border-b border-[#18324B]/18"
      >
        <button
          type="button"
          onClick={() => setActiveTab("search")}
          className={`min-h-11 cursor-pointer border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors sm:min-h-0 ${
            activeTab === "search"
              ? "border-[#C8754D] text-[#18324B]"
              : "border-transparent text-[#18324B]/62 hover:border-[#18324B]/25 hover:text-[#18324B]"
          }`}
        >
          Cari Trip ({openShipments.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("incoming")}
          className={`min-h-11 cursor-pointer border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors sm:min-h-0 ${
            activeTab === "incoming"
              ? "border-[#C8754D] text-[#18324B]"
              : "border-transparent text-[#18324B]/62 hover:border-[#18324B]/25 hover:text-[#18324B]"
          }`}
        >
          Permintaan Masuk ({bookingsData.summary.incoming_pending} pending)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("outgoing")}
          className={`min-h-11 cursor-pointer border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors sm:min-h-0 ${
            activeTab === "outgoing"
              ? "border-[#C8754D] text-[#18324B]"
              : "border-transparent text-[#18324B]/62 hover:border-[#18324B]/25 hover:text-[#18324B]"
          }`}
        >
          Booking Saya ({bookingsData.summary.outgoing_total})
        </button>
      </nav>

      {/* TAB A: Cari Trip */}
      {activeTab === "search" && (
        <section className="space-y-5">
          {openShipments.length === 0 ? (
            <div
              className={`${consolePanelClass} flex flex-col items-center justify-center border-dashed p-10 text-center`}
            >
              <Search
                className="h-7 w-7 text-[#18324B]/45"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <p className="mt-3 text-base font-semibold text-[#18324B]">
                Belum ada permintaan pengiriman berstatus Open.
              </p>
              <p className="mt-1 max-w-md text-xs text-[#18324B]/68">
                Buat permintaan pengiriman terlebih dahulu agar sistem dapat
                mencari trip penyedia armada yang sesuai.
              </p>
              <div className="mt-5">
                <Link
                  href="/dashboard/shipments"
                  className={consoleAccentBtnClass}
                >
                  Buat Permintaan Pengiriman
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className={`${consolePanelClass} p-5`}>
                <label
                  htmlFor="booking-shipment-selector"
                  className="block text-xs font-semibold uppercase tracking-[0.06em] text-[#18324B]/72"
                >
                  Pilih Shipment Open untuk Dicocokkan
                </label>
                <AppSelect
                  id="booking-shipment-selector"
                  value={selectedShipmentId}
                  onChange={(val) => void handleSelectShipment(val)}
                  searchable
                  searchPlaceholder="Cari asal, tujuan, atau jenis muatan..."
                  emptyMessage="Permintaan pengiriman tidak ditemukan."
                  options={openShipments.map((s) => ({
                    value: s.id,
                    label: `${s.origin_location} → ${s.destination_location} · ${s.cargo_type}`,
                    description: `${s.weight_kg.toLocaleString("id-ID")} kg · ${s.volume_m3} m³${
                      s.status === "open" &&
                      (s.interested_providers_count ?? 0) > 0
                        ? ` · Ada ${s.interested_providers_count} perusahaan berminat`
                        : ""
                    }`,
                    keywords: `${s.origin_location} ${s.destination_location} ${s.cargo_type}`,
                  }))}
                  className="mt-2"
                />

                {selectedShipment && (
                  <div className="mt-3 space-y-2.5 rounded-[6px] border border-[#18324B]/14 bg-[#ECE7DA]/55 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/10 pb-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/65">
                          Status Shipment:
                        </span>
                        <ShipmentStatusBadge status={selectedShipment.status} />
                        {selectedShipment.status === "open" && (
                          <span className="text-[11px] text-[#18324B]/74">
                            Open — Menunggu Booking Disetujui
                          </span>
                        )}
                        {selectedShipment.status === "open" &&
                          (selectedShipment.interested_providers_count ?? 0) >
                            0 && (
                            <span className="inline-flex rounded-[4px] border border-[#C8754D]/55 bg-[#C8754D]/16 px-2 py-0.5 text-[11px] font-semibold text-[#8C3F19]">
                              Ada Perusahaan Berminat (
                              {selectedShipment.interested_providers_count})
                            </span>
                          )}
                      </div>

                      {selectedShipment.status === "open" &&
                        (selectedShipment.interested_providers_count ?? 0) >
                          0 && (
                          <Link
                            href={`/dashboard/shipments?shipmentId=${selectedShipment.id}`}
                            className="inline-flex items-center font-semibold text-[#18324B] underline decoration-[#C8754D] underline-offset-2 hover:text-[#9A4B28]"
                          >
                            Lihat Detail &amp; Provider Berminat →
                          </Link>
                        )}
                    </div>

                    <dl className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/60">
                          Jadwal Pickup
                        </dt>
                        <dd className="mt-0.5 font-mono font-medium text-[#18324B]">
                          {formatBookingDateTime(
                            selectedShipment.pickup_scheduled_at
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/60">
                          Deadline
                        </dt>
                        <dd className="mt-0.5 font-mono font-medium text-[#18324B]">
                          {formatBookingDateTime(
                            selectedShipment.delivery_deadline_at
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#18324B]/60">
                          Armada Dibutuhkan
                        </dt>
                        <dd className="mt-0.5 font-semibold text-[#18324B]">
                          {selectedShipment.required_vehicle_type || "Fleksibel"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
              </div>

              {tripsLoading ? (
                <div
                  className={`${consolePanelClass} p-8 text-center text-sm text-[#18324B]/70`}
                >
                  Mencari trip yang memenuhi kriteria rute, jadwal, dan sisa
                  kapasitas...
                </div>
              ) : tripsError ? (
                <ConsoleAlert tone="error">{tripsError}</ConsoleAlert>
              ) : availableTrips.length === 0 ? (
                <div
                  className={`${consolePanelClass} border-dashed p-10 text-center`}
                >
                  <p className="text-base font-semibold text-[#18324B]">
                    Belum ada trip tersedia yang memenuhi kriteria shipment ini.
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#18324B]/68">
                    Kriteria kecocokan: perusahaan penyedia terverifikasi, status
                    trip scheduled, rute asal & tujuan cocok, jadwal berada di
                    dalam jendela pickup-deadline, tipe kendaraan sesuai, dan
                    sisa kapasitas mencukupi.
                  </p>
                </div>
              ) : (
                <div className={`${consolePanelClass} overflow-hidden`}>
                  <div className="divide-y divide-[#18324B]/12">
                    {availableTrips.map((trip) => (
                      <article
                        key={trip.id}
                        className="p-5 transition-colors hover:bg-[#ECE7DA]/35"
                      >
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex rounded-[4px] border border-[#18324B]/35 bg-[#18324B] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#F4F1E8]">
                                {trip.provider_company.name} · Verified
                              </span>
                              <span className="inline-flex rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/75 px-2 py-0.5 font-mono text-[11px] font-medium text-[#18324B]">
                                {trip.vehicle.vehicle_type} ·{" "}
                                {trip.vehicle.plate_number}
                              </span>
                            </div>

                            <h2 className="text-lg font-semibold text-[#18324B]">
                              {trip.origin_location} →{" "}
                              {trip.destination_location}
                            </h2>

                            <div className="grid gap-2 text-xs text-[#18324B]/74 sm:grid-cols-3">
                              <div>
                                <span className="font-medium text-[#18324B]/58">
                                  Berangkat:
                                </span>{" "}
                                <span className="font-mono font-medium text-[#18324B]">
                                  {formatBookingDateTime(
                                    trip.planned_departure_at
                                  )}
                                </span>
                              </div>
                              <div>
                                <span className="font-medium text-[#18324B]/58">
                                  Estimasi Tiba:
                                </span>{" "}
                                <span className="font-mono font-medium text-[#18324B]">
                                  {formatBookingDateTime(trip.planned_arrival_at)}
                                </span>
                              </div>
                              <div>
                                <span className="font-medium text-[#18324B]/58">
                                  Sisa Kapasitas:
                                </span>{" "}
                                <span className="font-mono font-semibold text-[#9A4B28]">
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
                              <span className="inline-flex rounded-[4px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-3 py-1.5 text-xs font-semibold text-[#8C3F19]">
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
                                  className={consoleAccentBtnClass}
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
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* TAB B: Permintaan Masuk (Provider) */}
      {activeTab === "incoming" && (
        <section className="space-y-4">
          <div
            className={`${consolePanelClass} flex flex-wrap items-center justify-between gap-3 p-4`}
          >
            <p className="text-xs text-[#18324B]/72">
              Permintaan booking yang masuk ke trip milik perusahaan Anda
              (diurutkan dengan status <strong>pending</strong> terlebih dahulu).
            </p>
            <AppSelect
              value={incomingStatusFilter}
              onChange={(val) => setIncomingStatusFilter(val)}
              ariaLabel="Filter status permintaan masuk"
              options={BOOKING_STATUS_OPTIONS}
              placeholder="Semua Status"
              className="w-full sm:w-48"
              minMenuWidth={200}
            />
          </div>

          {incomingBookings.length === 0 ? (
            <div
              className={`${consolePanelClass} flex flex-col items-center border-dashed p-10 text-center text-sm text-[#18324B]/68`}
            >
              <ClipboardCheck
                className="h-7 w-7 text-[#18324B]/42"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <p className="mt-2 font-medium">
                Belum ada permintaan booking masuk sesuai filter ini.
              </p>
            </div>
          ) : (
            <div className={`${consolePanelClass} divide-y divide-[#18324B]/12`}>
              {incomingBookings.map((booking) => (
                <article
                  key={booking.id}
                  className="p-5 transition-colors hover:bg-[#ECE7DA]/35"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/74">
                          <span>Status Booking:</span>
                          <BookingStatusBadge status={booking.status} />
                          {booking.status === "pending" && (
                            <span className="text-[#8C3F19]">
                              (Menunggu Persetujuan)
                            </span>
                          )}
                        </span>
                        {booking.requester_company && (
                          <span className="inline-flex rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/75 px-2 py-0.5 text-xs font-semibold text-[#18324B]">
                            Requester: {booking.requester_company.name}
                          </span>
                        )}
                        {booking.shipment && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/74">
                            <span>Status Shipment:</span>
                            <ShipmentStatusBadge
                              status={booking.shipment.status}
                            />
                            {booking.shipment.status === "open" && (
                              <span>— Menunggu Booking Disetujui</span>
                            )}
                          </span>
                        )}
                      </div>

                      <h2 className="text-lg font-semibold text-[#18324B]">
                        {booking.shipment?.origin_location} →{" "}
                        {booking.shipment?.destination_location}
                      </h2>

                      <div className="grid gap-2 text-xs text-[#18324B]/74 sm:grid-cols-3">
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Kapasitas Diminta:
                          </span>{" "}
                          <span className="font-mono font-semibold text-[#18324B]">
                            {booking.allocated_weight_kg.toLocaleString(
                              "id-ID"
                            )}{" "}
                            kg · {booking.allocated_volume_m3} m³
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Muatan:
                          </span>{" "}
                          <span className="font-medium text-[#18324B]">
                            {booking.shipment?.cargo_type}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Trip Armada:
                          </span>{" "}
                          <span className="font-mono font-medium text-[#18324B]">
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
                            className={consolePrimaryBtnClass}
                          >
                            Terima
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({ kind: "reject", booking })
                            }
                            className={consoleDangerBtnClass}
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
                            className={consoleDangerBtnClass}
                          >
                            Batalkan
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() =>
                          setDetailBookingTarget({
                            id: booking.id,
                            initialBooking: booking,
                          })
                        }
                        className={consoleSecondaryBtnClass}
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
          <div
            className={`${consolePanelClass} flex flex-wrap items-center justify-between gap-3 p-4`}
          >
            <p className="text-xs text-[#18324B]/72">
              Seluruh booking yang diajukan oleh perusahaan Anda beserta riwayat
              statusnya.
            </p>
            <AppSelect
              value={outgoingStatusFilter}
              onChange={(val) => setOutgoingStatusFilter(val)}
              ariaLabel="Filter status booking saya"
              options={BOOKING_STATUS_OPTIONS}
              placeholder="Semua Status"
              className="w-full sm:w-48"
              minMenuWidth={200}
            />
          </div>

          {outgoingBookings.length === 0 ? (
            <div
              className={`${consolePanelClass} flex flex-col items-center border-dashed p-10 text-center text-sm text-[#18324B]/68`}
            >
              <ClipboardCheck
                className="h-7 w-7 text-[#18324B]/42"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              <p className="mt-2 font-medium">
                Belum ada booking yang diajukan perusahaan Anda.
              </p>
            </div>
          ) : (
            <div className={`${consolePanelClass} divide-y divide-[#18324B]/12`}>
              {outgoingBookings.map((booking) => (
                <article
                  key={booking.id}
                  className="p-5 transition-colors hover:bg-[#ECE7DA]/35"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/74">
                          <span>Status Booking:</span>
                          <BookingStatusBadge status={booking.status} />
                          {booking.status === "pending" && (
                            <span className="text-[#8C3F19]">
                              (Menunggu Persetujuan)
                            </span>
                          )}
                        </span>
                        {booking.provider_company && (
                          <span className="inline-flex rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA]/75 px-2 py-0.5 text-xs font-semibold text-[#18324B]">
                            Provider: {booking.provider_company.name}
                          </span>
                        )}
                        {booking.trip && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/74">
                            <span>Status Trip:</span>
                            <TripStatusBadge status={booking.trip.status} />
                          </span>
                        )}
                      </div>

                      {booking.status === "pending" && (
                        <p className="text-[11px] text-[#18324B]/68">
                          Kontak pengemudi belum tersedia hingga provider
                          menyetujui booking.
                        </p>
                      )}
                      {(booking.status === "confirmed" ||
                        booking.status === "in_progress" ||
                        booking.status === "completed") &&
                        booking.driver_contact && (
                          <p className="inline-flex rounded-[4px] border border-[#18324B]/24 bg-[#18324B]/8 px-2 py-0.5 text-[11px] font-semibold text-[#18324B]">
                            Kontak pengemudi tersedia — buka Detail
                          </p>
                        )}

                      <h2 className="text-lg font-semibold text-[#18324B]">
                        {booking.trip?.origin_location} →{" "}
                        {booking.trip?.destination_location}
                      </h2>

                      <div className="grid gap-2 text-xs text-[#18324B]/74 sm:grid-cols-3">
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Alokasi Muatan:
                          </span>{" "}
                          <span className="font-mono font-semibold text-[#18324B]">
                            {booking.allocated_weight_kg.toLocaleString(
                              "id-ID"
                            )}{" "}
                            kg · {booking.allocated_volume_m3} m³
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Berangkat Trip:
                          </span>{" "}
                          <span className="font-mono font-medium text-[#18324B]">
                            {formatBookingDateTime(
                              booking.trip?.planned_departure_at
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="font-medium text-[#18324B]/58">
                            Diajukan Pada:
                          </span>{" "}
                          <span className="font-mono font-medium text-[#18324B]">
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
                          className={consoleDangerBtnClass}
                        >
                          Batalkan
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setDetailBookingTarget({
                            id: booking.id,
                            initialBooking: booking,
                          })
                        }
                        className={consoleSecondaryBtnClass}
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
            <h2 className="text-lg font-bold text-[#18324B]">
              {confirmDialog.kind === "create"
                ? "Konfirmasi Permintaan Booking"
                : confirmDialog.kind === "accept"
                ? "Konfirmasi Terima Booking"
                : confirmDialog.kind === "reject"
                ? "Konfirmasi Tolak Booking"
                : "Konfirmasi Pembatalan Booking"}
            </h2>

            {confirmDialog.kind === "create" ? (
              <div className="mt-3 space-y-3 text-xs text-[#18324B]/78">
                <p>
                  Anda akan mengajukan permintaan booking penuh dengan detail
                  berikut:
                </p>
                <div className="space-y-1.5 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/55 p-3.5">
                  <p>
                    <strong className="text-[#18324B]">Shipment:</strong>{" "}
                    {confirmDialog.shipment.origin_location} →{" "}
                    {confirmDialog.shipment.destination_location} (
                    {confirmDialog.shipment.cargo_type},{" "}
                    {confirmDialog.shipment.weight_kg.toLocaleString("id-ID")}{" "}
                    kg · {confirmDialog.shipment.volume_m3} m³)
                  </p>
                  <p>
                    <strong className="text-[#18324B]">Trip Provider:</strong>{" "}
                    {confirmDialog.trip.provider_company.name} —{" "}
                    {confirmDialog.trip.vehicle.vehicle_type} (
                    {confirmDialog.trip.vehicle.plate_number})
                  </p>
                  <p>
                    <strong className="text-[#18324B]">Jadwal Trip:</strong>{" "}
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
              <div className="mt-3 space-y-2 text-xs text-[#18324B]/78">
                <p>
                  {confirmDialog.kind === "accept"
                    ? "Menerima booking akan mengonfirmasi alokasi kapasitas trip, mengubah status shipment menjadi matched, dan otomatis membatalkan permintaan pending lain pada shipment yang sama."
                    : confirmDialog.kind === "reject"
                    ? "Menolak booking ini akan mengubah statusnya menjadi rejected dan memberi tahu pihak requester."
                    : confirmDialog.booking.status === "confirmed"
                    ? "Membatalkan booking confirmed sebelum trip dimulai akan mengembalikan kapasitas trip dan mengubah status shipment kembali ke open."
                    : "Membatalkan permintaan booking pending ini tidak dapat diurungkan."}
                </p>
                <div className="rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/55 p-3 font-mono text-[#18324B]">
                  Rute: {confirmDialog.booking.shipment?.origin_location} →{" "}
                  {confirmDialog.booking.shipment?.destination_location} (
                  {confirmDialog.booking.allocated_weight_kg.toLocaleString(
                    "id-ID"
                  )}{" "}
                  kg · {confirmDialog.booking.allocated_volume_m3} m³)
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={() => setConfirmDialog(null)}
                className={consoleSecondaryBtnClass}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={() => void handleConfirmAction()}
                className={
                  confirmDialog.kind === "reject" ||
                  confirmDialog.kind === "cancel"
                    ? consoleDangerBtnClass
                    : confirmDialog.kind === "accept"
                    ? consolePrimaryBtnClass
                    : consoleAccentBtnClass
                }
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
      {detailBookingTarget && (
        <BookingDetailModal
          bookingId={detailBookingTarget.id}
          initialBooking={detailBookingTarget.initialBooking}
          refreshNonce={detailRefreshNonce}
          onClose={() => setDetailBookingTarget(null)}
        />
      )}
    </div>
  );
}
