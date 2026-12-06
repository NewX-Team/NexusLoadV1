"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser, type AuthMeData } from "@/lib/api/auth";
import { openAuthorizedDocument } from "@/lib/api/company";
import {
  fetchDriverTripDetail,
  fetchDriverTrips,
  formatTripDateTime,
  submitDriverTripReport,
  type TripRecord,
  type TripReportRecord,
  type TripReportType,
} from "@/lib/api/trips";
import { ReportTypeBadge, TripStatusBadge } from "@/components/TripStatusBadge";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";

type DriverGateState =
  | { status: "loading" }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      me: AuthMeData;
      trips: TripRecord[];
    };

export function MyTripsContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<DriverGateState>({
    status: "loading",
  });

  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<{
    trip: TripRecord;
    reports: TripReportRecord[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  // Report form states
  const [activeReportType, setActiveReportType] =
    useState<TripReportType>("checkpoint");
  const [reportedLocation, setReportedLocation] = useState("");
  const [description, setDescription] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [submitSuccess, setSubmitSuccess] = useState("");
  const [photoOpeningId, setPhotoOpeningId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const loadSelectedTripDetail = useCallback(
    async (tripId: string, signal?: AbortSignal) => {
      const res = await fetchDriverTripDetail(tripId, signal);
      if (signal?.aborted) return;

      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        setDetailError(res.message);
        setDetailLoading(false);
        return;
      }

      setDetailData(res.data);
      setDetailError("");
      setDetailLoading(false);

      // Set sensible default action button for the trip state
      if (res.data.trip.status === "scheduled") {
        setActiveReportType("departure");
      } else if (res.data.trip.status === "in_transit") {
        setActiveReportType((prev) =>
          prev === "departure" ? "checkpoint" : prev
        );
      }
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then(async (meRes) => {
      if (!active || controller.signal.aborted) return;

      if (!meRes.ok) {
        if (meRes.status === 401 || meRes.status === 403) {
          router.replace("/login");
          return;
        }
        setGateState({ status: "error", message: meRes.message });
        return;
      }

      if (meRes.data.user.account_type !== "driver") {
        setGateState({
          status: "forbidden",
          message:
            "Halaman Perjalanan Saya hanya dapat diakses oleh akun Driver.",
        });
        return;
      }

      const tripsRes = await fetchDriverTrips(controller.signal);
      if (!active || controller.signal.aborted) return;

      if (!tripsRes.ok) {
        if (tripsRes.status === 401) {
          router.replace("/login");
          return;
        }
        setGateState({ status: "error", message: tripsRes.message });
        return;
      }

      const trips = tripsRes.data.trips;
      setGateState({ status: "ready", me: meRes.data, trips });

      const preferred =
        trips.find((t) => t.status === "in_transit") ??
        trips.find((t) => t.status === "scheduled") ??
        trips[0] ??
        null;

      if (preferred) {
        setSelectedTripId(preferred.id);
        setDetailLoading(true);
        loadSelectedTripDetail(preferred.id, controller.signal);
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router, loadSelectedTripDetail]);

  async function refreshDriverWorkspace(focusTripId?: string) {
    const tripsRes = await fetchDriverTrips();
    if (!tripsRes.ok) return;

    setGateState((prev) =>
      prev.status === "ready"
        ? { ...prev, trips: tripsRes.data.trips }
        : prev
    );

    const targetId = focusTripId ?? selectedTripId;
    if (targetId) {
      setDetailLoading(true);
      await loadSelectedTripDetail(targetId);
    }
  }

  function handleSelectTrip(tripId: string) {
    setSelectedTripId(tripId);
    setDetailLoading(true);
    setDetailError("");
    setSubmitError("");
    setSubmitSuccess("");
    setPhotoError("");
    loadSelectedTripDetail(tripId);
  }

  function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    if (!selected) {
      setPhotoFile(null);
      return;
    }

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png"];
    if (!allowedTypes.includes(selected.type)) {
      setSubmitError("Foto laporan hanya boleh berformat JPG, JPEG, atau PNG.");
      setPhotoFile(null);
      setFileInputKey((k) => k + 1);
      return;
    }

    if (selected.size > 10 * 1024 * 1024) {
      setSubmitError("Ukuran foto laporan maksimal 10 MB.");
      setPhotoFile(null);
      setFileInputKey((k) => k + 1);
      return;
    }

    setSubmitError("");
    setPhotoFile(selected);
  }

  async function handleReportSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detailData) return;

    setSubmitError("");
    setSubmitSuccess("");

    if (!reportedLocation.trim()) {
      setSubmitError("Lokasi saat ini wajib diisi secara manual.");
      return;
    }

    setSubmitting(true);
    const res = await submitDriverTripReport(detailData.trip.id, {
      report_type: activeReportType,
      reported_location: reportedLocation.trim(),
      description: description.trim() || undefined,
      photo: photoFile,
    });
    setSubmitting(false);

    if (!res.ok) {
      setSubmitError(res.message);
      return;
    }

    setSubmitSuccess(res.message || "Laporan perjalanan berhasil dikirim.");
    setReportedLocation("");
    setDescription("");
    setPhotoFile(null);
    setFileInputKey((k) => k + 1);

    await refreshDriverWorkspace(detailData.trip.id);
  }

  async function handleOpenReportPhoto(report: TripReportRecord) {
    if (!report.photo_download_url) return;
    setPhotoError("");
    setPhotoOpeningId(report.id);
    const result = await openAuthorizedDocument(report.photo_download_url, {
      download: false,
    });
    setPhotoOpeningId(null);
    if (!result.ok) {
      setPhotoError(result.message);
    }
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
          <div className="h-6 w-48 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-4 h-4 w-72 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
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
              : "Gagal Memuat Perjalanan"}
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

  const { me, trips } = gateState;
  const activeTrips = trips.filter((t) => t.status === "in_transit");
  const upcomingTrips = trips.filter((t) => t.status === "scheduled");
  const historyTrips = trips.filter(
    (t) => t.status === "completed" || t.status === "cancelled"
  );

  const renderTripCard = (trip: TripRecord) => {
    const isSelected = trip.id === selectedTripId;
    return (
      <button
        key={trip.id}
        type="button"
        onClick={() => handleSelectTrip(trip.id)}
        className={`w-full rounded-2xl border p-4 text-left transition ${
          isSelected
            ? "border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-950/30"
            : "border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <TripStatusBadge status={trip.status} />
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {trip.vehicle?.plate_number ?? "-"}
          </span>
        </div>
        <p className="mt-2 font-semibold text-zinc-950 dark:text-zinc-50">
          {trip.origin_location} → {trip.destination_location}
        </p>
        <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
          Rencana berangkat: {formatTripDateTime(trip.planned_departure_at)}
        </p>
      </button>
    );
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Link
              href="/dashboard"
              className="hover:text-blue-600 dark:hover:text-blue-400"
            >
              Dashboard
            </Link>
            <span>/</span>
            <span className="text-zinc-900 dark:text-zinc-100">
              Perjalanan Saya
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Perjalanan Saya —{" "}
            {me.driver_profile?.full_name ?? me.user.username}
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Pantau jadwal tugas dari perusahaan dan kirim laporan keberangkatan,
            checkpoint, insiden, serta kedatangan secara manual.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

      {trips.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center dark:border-zinc-700 dark:bg-zinc-900">
          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Belum ada perjalanan yang ditugaskan kepada Anda.
          </p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Perjalanan akan muncul di sini setelah perusahaan menjadwalkan dan
            menugaskan Anda sebagai pengemudi.
          </p>
        </section>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left column: Categorized trip list */}
          <aside className="space-y-5 lg:col-span-5">
            {activeTrips.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Sedang Berjalan ({activeTrips.length})
                </h2>
                <div className="space-y-2.5">
                  {activeTrips.map(renderTripCard)}
                </div>
              </section>
            )}

            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Terjadwal / Mendatang ({upcomingTrips.length})
              </h2>
              {upcomingTrips.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  Tidak ada perjalanan terjadwal.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {upcomingTrips.map(renderTripCard)}
                </div>
              )}
            </section>

            <section className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Riwayat Perjalanan ({historyTrips.length})
              </h2>
              {historyTrips.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  Belum ada riwayat perjalanan selesai atau dibatalkan.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {historyTrips.map(renderTripCard)}
                </div>
              )}
            </section>
          </aside>

          {/* Right column: Selected trip detail + report form + timeline */}
          <section className="lg:col-span-7">
            {detailLoading ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <div className="h-5 w-48 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="mt-4 h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/70" />
              </div>
            ) : detailError ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                {detailError}
              </div>
            ) : detailData ? (
              <div className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                {/* Detail Header */}
                <div className="space-y-2 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <TripStatusBadge status={detailData.trip.status} />
                    {detailData.trip.vehicle && (
                      <InspectionStatusBadge
                        status={detailData.trip.vehicle.inspection_status}
                      />
                    )}
                    {detailData.trip.company_name && (
                      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        · {detailData.trip.company_name}
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-zinc-950 dark:text-zinc-50">
                    {detailData.trip.origin_location} →{" "}
                    {detailData.trip.destination_location}
                  </h2>
                </div>

                {/* Trip Info */}
                <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-800/40 sm:grid-cols-2">
                  <div>
                    <p className="text-zinc-500 dark:text-zinc-400">Armada</p>
                    <p className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                      {detailData.trip.vehicle
                        ? `${detailData.trip.vehicle.plate_number} (${detailData.trip.vehicle.vehicle_type})`
                        : "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 dark:text-zinc-400">
                      Kapasitas Ditawarkan
                    </p>
                    <p className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                      {detailData.trip.offered_weight_kg.toLocaleString(
                        "id-ID"
                      )}{" "}
                      kg · {detailData.trip.offered_volume_m3} m³
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 dark:text-zinc-400">
                      Rencana Berangkat → Tiba
                    </p>
                    <p className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                      {formatTripDateTime(
                        detailData.trip.planned_departure_at
                      )}{" "}
                      →{" "}
                      {formatTripDateTime(detailData.trip.planned_arrival_at)}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500 dark:text-zinc-400">
                      Waktu Aktual
                    </p>
                    <p className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                      {detailData.trip.actual_departure_at
                        ? `Berangkat ${formatTripDateTime(
                            detailData.trip.actual_departure_at
                          )}`
                        : "Belum berangkat"}
                      {detailData.trip.actual_arrival_at
                        ? ` · Tiba ${formatTripDateTime(
                            detailData.trip.actual_arrival_at
                          )}`
                        : ""}
                    </p>
                  </div>
                  {(detailData.trip.origin_address ||
                    detailData.trip.destination_address) && (
                    <div className="sm:col-span-2">
                      <p className="text-zinc-500 dark:text-zinc-400">
                        Alamat Muat & Bongkar
                      </p>
                      <p className="mt-0.5 text-zinc-800 dark:text-zinc-200">
                        Asal: {detailData.trip.origin_address ?? "-"} | Tujuan:{" "}
                        {detailData.trip.destination_address ?? "-"}
                      </p>
                    </div>
                  )}
                </div>

                {/* Contextual Report Form */}
                {(detailData.trip.status === "scheduled" ||
                  detailData.trip.status === "in_transit") && (
                  <form
                    onSubmit={handleReportSubmit}
                    className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/40 p-5 dark:border-blue-900/50 dark:bg-blue-950/20"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                        Kirim Laporan Perjalanan
                      </h3>
                      <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        Waktu pencatatan ditentukan otomatis oleh server. Lokasi
                        diisi secara manual tanpa pelacakan GPS.
                      </p>
                    </div>

                    {submitError && (
                      <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        {submitError}
                      </div>
                    )}

                    {submitSuccess && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                        {submitSuccess}
                      </div>
                    )}

                    {/* Action Type Selector */}
                    <div className="flex flex-wrap gap-2">
                      {detailData.trip.status === "scheduled" ? (
                        <button
                          type="button"
                          onClick={() => setActiveReportType("departure")}
                          className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                            activeReportType === "departure"
                              ? "bg-blue-600 text-white"
                              : "border border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                          }`}
                        >
                          Laporkan Keberangkatan
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setActiveReportType("checkpoint")}
                            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                              activeReportType === "checkpoint"
                                ? "bg-indigo-600 text-white"
                                : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                            }`}
                          >
                            Kirim Checkpoint
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveReportType("incident")}
                            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                              activeReportType === "incident"
                                ? "bg-red-600 text-white"
                                : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                            }`}
                          >
                            Laporkan Insiden
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveReportType("arrival")}
                            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                              activeReportType === "arrival"
                                ? "bg-emerald-600 text-white"
                                : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                            }`}
                          >
                            Laporkan Kedatangan
                          </button>
                        </>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Lokasi Saat Ini (Manual){" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={reportedLocation}
                        onChange={(e) => setReportedLocation(e.target.value)}
                        placeholder="Contoh: Gerbang Tol Cikampek KM 70 / Gudang Tujuan Surabaya"
                        className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Catatan / Keterangan (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={
                          activeReportType === "incident"
                            ? "Jelaskan kendala/insiden yang terjadi..."
                            : "Tambahkan catatan kondisi muatan, dokumen, atau rute..."
                        }
                        className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 outline-none focus:border-blue-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Foto Dokumentasi (Opsional, JPG/JPEG/PNG maks. 10 MB)
                      </label>
                      <input
                        key={fileInputKey}
                        type="file"
                        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                        onChange={handlePhotoChange}
                        className="block w-full text-xs text-zinc-600 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-200 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-zinc-800 hover:file:bg-zinc-300 dark:text-zinc-400 dark:file:bg-zinc-700 dark:file:text-zinc-100"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                      >
                        {submitting
                          ? "Mengirim Laporan..."
                          : activeReportType === "departure"
                          ? "Kirim Laporan Keberangkatan"
                          : activeReportType === "checkpoint"
                          ? "Kirim Checkpoint"
                          : activeReportType === "incident"
                          ? "Kirim Laporan Insiden"
                          : "Kirim Laporan Kedatangan"}
                      </button>
                    </div>
                  </form>
                )}

                {/* Reports Timeline */}
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Riwayat Laporan ({detailData.reports.length})
                  </h3>

                  {photoError && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {photoError}
                    </p>
                  )}

                  {detailData.reports.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-200 p-5 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                      Belum ada laporan yang dikirim untuk perjalanan ini.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {detailData.reports.map((report) => (
                        <div
                          key={report.id}
                          className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <ReportTypeBadge type={report.report_type} />
                              <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                {report.reported_location}
                              </span>
                            </div>
                            <span className="text-xs text-zinc-500 dark:text-zinc-400">
                              {formatTripDateTime(report.reported_at)}
                            </span>
                          </div>
                          {report.description && (
                            <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                              {report.description}
                            </p>
                          )}
                          {report.has_photo && report.photo_download_url && (
                            <div className="mt-2">
                              <button
                                type="button"
                                disabled={photoOpeningId === report.id}
                                onClick={() => handleOpenReportPhoto(report)}
                                className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-60 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
                              >
                                {photoOpeningId === report.id
                                  ? "Membuka foto..."
                                  : "Lihat Foto Laporan"}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            ) : null}
          </section>
        </div>
      )}
    </main>
  );
}
