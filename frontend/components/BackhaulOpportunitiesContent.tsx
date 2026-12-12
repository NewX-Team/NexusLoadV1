"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchBackhaulRecommendations,
  formatBackhaulDateTime,
  hasEvaluatedRiskFlags,
  scanBackhaulOpportunities,
  updateBackhaulRecommendationStatus,
  type AllowedBackhaulStatusTransition,
  type BackhaulListData,
  type BackhaulRecommendationItem,
  type BackhaulScanData,
} from "@/lib/api/backhaul";
import { fetchCompanyTrips, type TripRecord } from "@/lib/api/trips";
import { BackhaulDetailModal } from "@/components/BackhaulDetailModal";
import { BackhaulRecommendationCard } from "@/components/BackhaulRecommendationCard";

type GateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "verification_required"; verificationStatus: string; companyName: string }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      data: BackhaulListData;
      eligibleTrips: TripRecord[];
    };

export function BackhaulOpportunitiesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTripIdParam = searchParams.get("tripId") ?? "";

  const [gateState, setGateState] = useState<GateState>({ status: "loading" });

  const [statusFilter, setStatusFilter] = useState("");
  const [modelVersionFilter, setModelVersionFilter] = useState("");
  const [tripFilter, setTripFilter] = useState(initialTripIdParam);
  const [scanTripId, setScanTripId] = useState(initialTripIdParam);

  const [knownModelVersions, setKnownModelVersions] = useState<string[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<
    | { kind: "result"; data: BackhaulScanData }
    | { kind: "error"; message: string; code?: string }
    | null
  >(null);

  const [detailRecId, setDetailRecId] = useState<string | null>(null);
  const [updatingRecId, setUpdatingRecId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const scanLockRef = useRef(false);

  const mergeKnownVersions = useCallback((versions: string[]) => {
    if (!Array.isArray(versions) || versions.length === 0) return;
    setKnownModelVersions((prev) => {
      const merged = new Set([...prev, ...versions]);
      return Array.from(merged);
    });
  }, []);

  const loadRecommendations = useCallback(
    async (
      filters: { status: string; modelVersion: string; tripId: string },
      options: { includeTrips?: boolean; signal?: AbortSignal } = {}
    ) => {
      const listPromise = fetchBackhaulRecommendations(
        {
          status: filters.status,
          modelVersion: filters.modelVersion,
          tripId: filters.tripId,
        },
        options.signal
      );

      const tripsPromise = options.includeTrips
        ? fetchCompanyTrips({ limit: 100 }, options.signal)
        : Promise.resolve(null);

      const [listRes, tripsRes] = await Promise.all([listPromise, tripsPromise]);
      if (options.signal?.aborted) return;

      if (!listRes.ok) {
        if (listRes.status === 401) {
          router.replace("/login");
          return;
        }
        if (listRes.code === "COMPANY_PROFILE_REQUIRED") {
          setGateState({ status: "needs_onboarding" });
          return;
        }
        if (listRes.code === "COMPANY_NOT_VERIFIED") {
          setGateState({
            status: "verification_required",
            verificationStatus: "pending",
            companyName: "Perusahaan Anda",
          });
          return;
        }

        // Preserve existing loaded data if already ready so user can retry without losing state
        setGateState((prev) => {
          if (prev.status === "ready") {
            setListError(listRes.message);
            return prev;
          }
          return { status: "error", message: listRes.message };
        });
        return;
      }

      setListError(null);
      mergeKnownVersions(listRes.data.model_versions_present);

      const nextTrips =
        tripsRes && tripsRes.ok
          ? tripsRes.data.trips.filter(
              (t) => t.status === "scheduled" || t.status === "in_transit"
            )
          : null;

      setGateState((prev) => ({
        status: "ready",
        data: listRes.data,
        eligibleTrips:
          nextTrips ?? (prev.status === "ready" ? prev.eligibleTrips : []),
      }));
    },
    [router, mergeKnownVersions]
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
            "Halaman Peluang Backhaul AI hanya tersedia untuk akun Company.",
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

      if (meRes.data.company_membership.verification_status !== "verified") {
        setGateState({
          status: "verification_required",
          verificationStatus: meRes.data.company_membership.verification_status,
          companyName: meRes.data.company_membership.company_name,
        });
        return;
      }

      loadRecommendations(
        { status: "", modelVersion: "", tripId: initialTripIdParam },
        { includeTrips: true, signal: controller.signal }
      );
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router, initialTripIdParam, loadRecommendations]);

  async function applyFilters(next: {
    status?: string;
    modelVersion?: string;
    tripId?: string;
  }) {
    const resolved = {
      status: next.status ?? statusFilter,
      modelVersion: next.modelVersion ?? modelVersionFilter,
      tripId: next.tripId ?? tripFilter,
    };
    setIsRefreshing(true);
    await loadRecommendations(resolved);
    setIsRefreshing(false);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    void applyFilters({ status: nextStatus });
  }

  function handleModelVersionFilterChange(nextVersion: string) {
    setModelVersionFilter(nextVersion);
    void applyFilters({ modelVersion: nextVersion });
  }

  function handleTripFilterChange(nextTripId: string) {
    setTripFilter(nextTripId);
    void applyFilters({ tripId: nextTripId });
  }

  function handleResetFilters() {
    setStatusFilter("");
    setModelVersionFilter("");
    setTripFilter("");
    void applyFilters({ status: "", modelVersion: "", tripId: "" });
  }

  async function handleRunScan() {
    if (scanLockRef.current || isScanning) return;
    scanLockRef.current = true;
    setIsScanning(true);
    setScanFeedback(null);
    setStatusFeedback(null);

    try {
      const res = await scanBackhaulOpportunities(
        scanTripId ? { tripId: scanTripId } : {}
      );

      if (!res.ok) {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        setScanFeedback({
          kind: "error",
          message: res.message,
          code: res.code,
        });
        return;
      }

      setScanFeedback({ kind: "result", data: res.data });
      if (res.data.model_version) {
        mergeKnownVersions([res.data.model_version]);
      }

      // Selalu refresh daftar dari GET endpoint agar urutan/status terkunci sinkron dengan PostgreSQL
      setIsRefreshing(true);
      await loadRecommendations(
        {
          status: statusFilter,
          modelVersion: modelVersionFilter,
          tripId: tripFilter,
        },
        { includeTrips: true }
      );
      setIsRefreshing(false);
    } finally {
      scanLockRef.current = false;
      setIsScanning(false);
    }
  }

  async function handleStatusUpdate(
    recommendationId: string,
    nextStatus: AllowedBackhaulStatusTransition
  ) {
    if (updatingRecId) return;
    setUpdatingRecId(recommendationId);
    setStatusFeedback(null);

    const res = await updateBackhaulRecommendationStatus(
      recommendationId,
      nextStatus
    );

    if (!res.ok) {
      if (res.status === 401) {
        router.replace("/login");
        setUpdatingRecId(null);
        return;
      }

      if (res.code === "RECOMMENDATION_STATUS_LOCKED") {
        setStatusFeedback({
          type: "error",
          message:
            "Status rekomendasi ini sudah terkunci (expired/dismissed) di backend. Daftar dimuat ulang untuk sinkronisasi.",
        });
        await loadRecommendations({
          status: statusFilter,
          modelVersion: modelVersionFilter,
          tripId: tripFilter,
        });
      } else {
        setStatusFeedback({
          type: "error",
          message: res.message,
        });
      }
      setUpdatingRecId(null);
      return;
    }

    const labelMap: Record<AllowedBackhaulStatusTransition, string> = {
      viewed: "Sudah Dilihat",
      accepted: "Diterima",
      dismissed: "Diabaikan",
    };

    setStatusFeedback({
      type: "success",
      message: `Status rekomendasi berhasil diperbarui menjadi '${labelMap[nextStatus]}'.`,
    });

    // Refresh dari GET endpoint supaya filter status dan data tersimpan selalu akurat
    await loadRecommendations({
      status: statusFilter,
      modelVersion: modelVersionFilter,
      tripId: tripFilter,
    });
    setUpdatingRecId(null);
  }

  function handleOpenDetail(rec: BackhaulRecommendationItem) {
    setStatusFeedback(null);
    setDetailRecId(rec.recommendation_id);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    await logoutUser();
    router.replace("/login");
  }

  const activeDetailRec = useMemo(() => {
    if (gateState.status !== "ready" || !detailRecId) return null;
    return (
      gateState.data.recommendations.find(
        (r) => r.recommendation_id === detailRecId
      ) ?? null
    );
  }, [gateState, detailRecId]);

  const overviewStats = useMemo(() => {
    if (gateState.status !== "ready") {
      return null;
    }
    const items = gateState.data.recommendations;
    const total = items.length;
    const pendingReview = items.filter(
      (r) => r.status === "suggested" || r.status === "viewed"
    ).length;
    const accepted = items.filter((r) => r.status === "accepted").length;
    const evaluatedItems = items.filter((r) => hasEvaluatedRiskFlags(r));
    const withRiskWarnings = evaluatedItems.filter(
      (r) => (r.risk_flags?.length ?? 0) > 0
    ).length;

    return {
      total,
      pendingReview,
      accepted,
      evaluatedCount: evaluatedItems.length,
      withRiskWarnings,
    };
  }, [gateState]);

  if (gateState.status === "loading") {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="h-6 w-56 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="mt-3 h-4 w-80 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/60"
              />
            ))}
          </div>
          <div className="mt-6 space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-2xl bg-zinc-100 dark:bg-zinc-800/50"
              />
            ))}
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            Profil Perusahaan Belum Lengkap
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Lengkapi profil perusahaan Anda terlebih dahulu sebelum memindai dan
            mengelola rekomendasi peluang backhaul AI.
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

  if (gateState.status === "verification_required") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-amber-200 bg-white p-8 shadow-sm dark:border-amber-900/60 dark:bg-zinc-900">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Verifikasi Perusahaan Diperlukan
          </p>
          <h1 className="mt-1.5 text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            Akses Peluang Backhaul AI Belum Aktif
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Status verifikasi <strong>{gateState.companyName}</strong> saat ini{" "}
            <span className="font-mono font-semibold">
              {gateState.verificationStatus}
            </span>
            . Hanya perusahaan yang telah diverifikasi oleh Super Admin yang
            dapat memindai dan membaca rekomendasi peluang backhaul.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/dashboard"
              className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Ke Dashboard & Verifikasi
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-rose-200 bg-white p-8 shadow-sm dark:border-rose-900/60 dark:bg-zinc-900">
          <h1 className="text-xl font-semibold text-zinc-950 dark:text-zinc-50">
            {gateState.status === "forbidden"
              ? "Akses Ditolak"
              : "Gagal Memuat Peluang Backhaul"}
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {gateState.message}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {gateState.status === "error" && (
              <button
                type="button"
                onClick={() => {
                  setGateState({ status: "loading" });
                  void loadRecommendations(
                    {
                      status: statusFilter,
                      modelVersion: modelVersionFilter,
                      tripId: tripFilter,
                    },
                    { includeTrips: true }
                  );
                }}
                className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Coba Lagi
              </button>
            )}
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

  const { data, eligibleTrips } = gateState;
  const hasActiveFilters = Boolean(
    statusFilter || modelVersionFilter || tripFilter
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      {/* Header */}
      <header className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <Link
              href="/dashboard"
              className="hover:text-blue-600 dark:hover:text-blue-400"
            >
              Dashboard
            </Link>
            <span>/</span>
            <span className="text-zinc-900 dark:text-zinc-100">
              Peluang Backhaul AI
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
            Peluang Backhaul AI
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Temukan peluang muatan untuk perjalanan kembali armada Anda
            berdasarkan kesesuaian rute, kapasitas, dan waktu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isScanning}
            onClick={handleRunScan}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
          >
            {isScanning && (
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                aria-hidden="true"
              />
            )}
            {isScanning ? "Memindai Peluang..." : "Pindai Peluang Backhaul"}
          </button>

          <Link
            href="/dashboard"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            Dashboard
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            {isLoggingOut ? "Keluar..." : "Keluar"}
          </button>
        </div>
      </header>

      {/* Overview Statistics */}
      {overviewStats && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              Ringkasan data untuk{" "}
              <strong>{data.company.name}</strong> (
              {hasActiveFilters
                ? "mengikuti filter aktif"
                : "seluruh rekomendasi tersimpan"}
              )
            </span>
            {data.model_versions_present.length > 0 && (
              <span className="font-mono text-[11px]">
                Versi model tersimpan:{" "}
                {data.model_versions_present.join(", ")}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Total Rekomendasi
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-zinc-950 dark:text-zinc-50">
                {overviewStats.total}
              </p>
            </div>

            <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-sm dark:border-blue-900/50 dark:bg-zinc-900">
              <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                Perlu Ditinjau (Suggested / Viewed)
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-300">
                {overviewStats.pendingReview}
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm dark:border-emerald-900/50 dark:bg-zinc-900">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Diterima
              </p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {overviewStats.accepted}
              </p>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm dark:border-amber-900/50 dark:bg-zinc-900">
              <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Peringatan Operasional
              </p>
              {overviewStats.evaluatedCount > 0 ? (
                <>
                  <p className="mt-1.5 text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
                    {overviewStats.withRiskWarnings}
                    <span className="ml-1.5 text-xs font-normal text-zinc-500 dark:text-zinc-400">
                      / {overviewStats.evaluatedCount} dievaluasi flag
                    </span>
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Belum ada data model V3B dengan evaluasi flag risiko
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Scan Controls & Filters */}
      <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 border-b border-zinc-100 pb-4 lg:flex-row lg:items-center lg:justify-between dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Pemindaian Peluang Balik
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
              Pemindaian mengevaluasi trip aktif (scheduled / in_transit)
              terhadap permintaan muatan terbuka arah balik yang memenuhi syarat
              kelayakan rute, kapasitas, dan jadwal.
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center">
            <select
              value={scanTripId}
              onChange={(e) => setScanTripId(e.target.value)}
              disabled={isScanning}
              aria-label="Pilih cakupan trip untuk dipindai"
              className="min-h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500 disabled:opacity-60 sm:min-h-0 sm:w-auto sm:max-w-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Trip Eligible ({eligibleTrips.length})</option>
              {eligibleTrips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.origin_location} → {trip.destination_location} (
                  {formatBackhaulDateTime(trip.planned_departure_at)})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isScanning}
              onClick={handleRunScan}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {isScanning ? "Memindai..." : "Jalankan Scan"}
            </button>
          </div>
        </div>

        {/* Retrieval Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value)}
              disabled={isRefreshing}
              aria-label="Filter status rekomendasi"
              className="min-h-11 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="suggested">Disarankan (suggested)</option>
              <option value="viewed">Sudah Dilihat (viewed)</option>
              <option value="accepted">Diterima (accepted)</option>
              <option value="dismissed">Diabaikan (dismissed)</option>
              <option value="expired">Kedaluwarsa (expired)</option>
            </select>

            <select
              value={modelVersionFilter}
              onChange={(e) => handleModelVersionFilterChange(e.target.value)}
              disabled={isRefreshing}
              aria-label="Filter versi model AI"
              className="min-h-11 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="">Semua Versi Model</option>
              {knownModelVersions.map((ver) => (
                <option key={ver} value={ver}>
                  Model v{ver}
                </option>
              ))}
            </select>

            {eligibleTrips.length > 0 && (
              <select
                value={tripFilter}
                onChange={(e) => handleTripFilterChange(e.target.value)}
                disabled={isRefreshing}
                aria-label="Filter berdasarkan trip awal"
                className="min-h-11 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-blue-500 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <option value="">Semua Trip</option>
                {eligibleTrips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    Trip: {trip.origin_location} → {trip.destination_location}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-11 cursor-pointer rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 sm:min-h-0 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Reset Filter
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => applyFilters({})}
            className="min-h-11 cursor-pointer rounded-xl border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-60 sm:min-h-0 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {isRefreshing ? "Memuat..." : "Muat Ulang"}
          </button>
        </div>
      </section>

      {/* Scan Outcome Banner */}
      {scanFeedback?.kind === "error" && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <p className="font-semibold">Pemindaian Gagal</p>
          <p className="mt-1 text-xs">{scanFeedback.message}</p>
        </div>
      )}

      {scanFeedback?.kind === "result" && (
        <div
          role="status"
          className={`rounded-2xl border p-4 text-xs ${
            scanFeedback.data.ai_status === "scored"
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
              : scanFeedback.data.ai_status === "no_candidates"
                ? "border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
          }`}
        >
          {scanFeedback.data.ai_status === "scored" && (
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                Pemindaian Selesai ({scanFeedback.data.recommendations.length}{" "}
                rekomendasi aktif diperbarui/disimpan)
              </p>
              <p>
                Trip dipindai:{" "}
                <strong className="font-mono">
                  {scanFeedback.data.eligible_trips_scanned}
                </strong>{" "}
                · Kandidat eligible:{" "}
                <strong className="font-mono">
                  {scanFeedback.data.eligible_candidates_count}
                </strong>{" "}
                · Model aktif:{" "}
                <strong className="font-mono">
                  v{scanFeedback.data.model_version}
                </strong>{" "}
                ({scanFeedback.data.model_type || "-"})
                {scanFeedback.data.target_semantics
                  ? ` · Target: ${scanFeedback.data.target_semantics}`
                  : ""}
              </p>
            </div>
          )}

          {scanFeedback.data.ai_status === "no_candidates" && (
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                Tidak Ada Peluang Backhaul Eligible Ditemukan
              </p>
              <p>
                {scanFeedback.data.message} (Trip dipindai:{" "}
                <span className="font-mono">
                  {scanFeedback.data.eligible_trips_scanned}
                </span>
                , kandidat eligible:{" "}
                <span className="font-mono">
                  {scanFeedback.data.eligible_candidates_count}
                </span>
                ).
              </p>
            </div>
          )}

          {scanFeedback.data.ai_status === "unavailable" && (
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                Layanan AI Engine Tidak Tersedia untuk Pemindaian Baru
              </p>
              <p>{scanFeedback.data.message}</p>
              <p className="font-mono text-[11px]">
                Selector: {scanFeedback.data.requested_model_selector || "-"} ·
                Kode: {scanFeedback.data.ai_error_code || "UNAVAILABLE"}
                {scanFeedback.data.ai_error_status
                  ? ` (HTTP ${scanFeedback.data.ai_error_status})`
                  : ""}
              </p>
              <p>
                Rekomendasi tersimpan sebelumnya di bawah tetap dipertahankan dan
                tidak diganti dengan skor palsu.
              </p>
            </div>
          )}
        </div>
      )}

      {/* List Refresh / Status Feedback Banners */}
      {listError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span>Gagal memperbarui daftar: {listError}</span>
          <button
            type="button"
            onClick={() => applyFilters({})}
            className="cursor-pointer rounded-lg border border-rose-300 bg-white px-3 py-1 font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-zinc-900 dark:text-rose-300"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {statusFeedback && !activeDetailRec && (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-3 text-xs ${
            statusFeedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300"
          }`}
        >
          {statusFeedback.message}
        </div>
      )}

      {/* Cross-version Isolation Notice */}
      {(data.ranking_mode === "separated_by_model_version" ||
        data.cross_version_score_comparison_blocked) && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Peringkat Dipisahkan per Versi Model (
            {data.model_versions_present.join(", ")})
          </p>
          <p className="mt-0.5">
            Rekomendasi berasal dari lebih dari satu versi model dengan skala
            kalibrasi berbeda. Skor antar-versi <strong>tidak</strong>{" "}
            dibandingkan secara global; peringkat (#1, #2, ...) hanya berlaku di
            dalam kelompok versi model masing-masing.
          </p>
        </div>
      )}

      {/* Empty States or Grouped Recommendations */}
      {data.recommendations.length === 0 ? (
        hasActiveFilters ? (
          <section className="rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Tidak ada rekomendasi untuk filter ini.
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Ubah atau atur ulang filter status, versi model, atau trip untuk
              melihat rekomendasi lain yang tersimpan.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 sm:min-h-0 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Reset Filter
            </button>
          </section>
        ) : (
          <section className="rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
              Belum Ada Rekomendasi Backhaul Tersimpan
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Jalankan pemindaian peluang backhaul untuk mencocokkan perjalanan
              terjadwal Anda yang masih aktif dengan permintaan pengiriman
              terbuka arah balik dari perusahaan lain.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                disabled={isScanning}
                onClick={handleRunScan}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60 sm:min-h-0"
              >
                {isScanning ? "Memindai..." : "Pindai Peluang Backhaul"}
              </button>
              <Link
                href="/dashboard/trips"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-zinc-300 px-4 py-2.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 sm:min-h-0 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Kelola Perjalanan
              </Link>
            </div>
          </section>
        )
      ) : (
        <div className="space-y-6">
          {data.recommendations_by_model_version.map((group) => (
            <section key={group.model_version} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-mono text-sm font-bold text-zinc-950 dark:text-zinc-50">
                    Model v{group.model_version}
                  </h2>
                  {group.model_type && (
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {group.model_type}
                    </span>
                  )}
                  {group.target_semantics && (
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                      {group.target_semantics}
                    </span>
                  )}
                </div>
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {group.count} rekomendasi (ranking internal versi ini)
                </span>
              </div>

              <div className="space-y-4">
                {group.recommendations.map((rec) => (
                  <BackhaulRecommendationCard
                    key={rec.recommendation_id}
                    recommendation={rec}
                    isUpdatingStatus={updatingRecId === rec.recommendation_id}
                    onOpenDetail={handleOpenDetail}
                    onQuickUpdateStatus={handleStatusUpdate}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {activeDetailRec && (
        <BackhaulDetailModal
          recommendation={activeDetailRec}
          isUpdatingStatus={updatingRecId === activeDetailRec.recommendation_id}
          actionFeedback={statusFeedback}
          onClose={() => setDetailRecId(null)}
          onUpdateStatus={handleStatusUpdate}
        />
      )}
    </main>
  );
}
