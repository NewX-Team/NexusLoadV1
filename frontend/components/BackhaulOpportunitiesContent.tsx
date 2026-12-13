"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Compass, HelpCircle, RefreshCw, Search } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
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
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsoleMetricStrip,
  ConsolePageHeader,
  VerificationStatusTag,
  consoleAccentBtnClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const BACKHAUL_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua status" },
  { value: "suggested", label: "Disarankan" },
  { value: "viewed", label: "Sudah dilihat" },
  { value: "accepted", label: "Tertarik" },
  { value: "dismissed", label: "Diabaikan" },
  { value: "expired", label: "Kedaluwarsa" },
];

type GateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | {
      status: "verification_required";
      verificationStatus: string;
      companyName: string;
    }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | {
      status: "ready";
      data: BackhaulListData;
      eligibleTrips: TripRecord[];
    };

const HOW_IT_WORKS_STEPS = [
  {
    step: "1",
    title: "Mencari perjalanan yang berpeluang membawa muatan balik",
    detail:
      "Sistem memeriksa perjalanan perusahaan Anda yang berstatus terjadwal atau sedang berjalan dengan armada aktif.",
  },
  {
    step: "2",
    title: "Mencocokkan arah perjalanan dan kebutuhan pengiriman",
    detail:
      "Hanya permintaan muatan terbuka arah sebaliknya dari perusahaan lain yang memenuhi syarat rute, kapasitas, jadwal, dan kelayakan kendaraan yang dipilih.",
  },
  {
    step: "3",
    title: "Menilai tingkat kecocokan peluang",
    detail:
      "Model analisis menghitung skor kecocokan (0–100) berdasarkan penggunaan kapasitas, perkiraan waktu, dan informasi inspeksi kendaraan.",
  },
  {
    step: "4",
    title: "Menandai kondisi operasional yang perlu diperhatikan",
    detail:
      "Pemeriksaan aturan operasional secara terpisah menyoroti tenggat waktu ketat, muatan hampir penuh, waktu tunggu lama, atau catatan inspeksi kendaraan.",
  },
  {
    step: "5",
    title: "Perusahaan meninjau hasil dan menentukan tindak lanjut",
    detail:
      "Anda dapat menandai peluang sebagai sudah dilihat, tertarik, atau diabaikan, lalu melanjutkan transaksi resmi melalui menu Booking.",
  },
];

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
            "Halaman Peluang Muatan Balik hanya tersedia untuk akun Perusahaan.",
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

      void loadRecommendations(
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
            "Keputusan pada rekomendasi ini sudah dikunci (diabaikan atau kedaluwarsa) dan tidak dapat diubah lagi. Daftar diperbarui ulang.",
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
      viewed: "Sudah dilihat",
      accepted: "Tertarik",
      dismissed: "Diabaikan",
    };

    setStatusFeedback({
      type: "success",
      message:
        nextStatus === "accepted"
          ? "Peluang ditandai sebagai 'Tertarik'. Untuk melanjutkan transaksi, proses pemesanan dilakukan melalui menu Booking."
          : `Status rekomendasi berhasil diperbarui menjadi '${labelMap[nextStatus]}'.`,
    });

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
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat peluang muatan balik...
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
          description="Lengkapi profil perusahaan Anda terlebih dahulu sebelum memindai dan meninjau rekomendasi peluang muatan balik."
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

  if (gateState.status === "verification_required") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Akses Peluang Muatan Balik Belum Aktif"
          description={`Akun ${gateState.companyName} belum terverifikasi. Hanya perusahaan yang telah diverifikasi oleh Super Admin yang dapat mencari dan meninjau rekomendasi muatan balik.`}
          badge={<VerificationStatusTag status={gateState.verificationStatus} />}
          actions={
            <Link href="/dashboard" className={consoleAccentBtnClass}>
              Ke Dashboard & Verifikasi
            </Link>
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
              : "Gagal Memuat Peluang Muatan Balik"
          }
          description={gateState.message}
          actions={
            <>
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
                  className={consolePrimaryBtnClass}
                >
                  Coba Lagi
                </button>
              )}
              <Link href="/dashboard" className={consoleSecondaryBtnClass}>
                Kembali ke Dashboard
              </Link>
            </>
          }
        />
      </div>
    );
  }

  const { data, eligibleTrips } = gateState;
  const hasActiveFilters = Boolean(
    statusFilter || modelVersionFilter || tripFilter
  );

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={data.company.name}
        title="Peluang Muatan Balik"
        description="Temukan muatan pengisi untuk rute kembali armada Anda, lengkap dengan penilaian kecocokan dan pemeriksaan kondisi operasional."
        actions={
          <button
            type="button"
            disabled={isScanning}
            onClick={() => void handleRunScan()}
            className={`${consoleAccentBtnClass} min-h-11 shrink-0 whitespace-nowrap sm:min-h-0`}
          >
            {isScanning ? (
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#FBF9F4] border-t-transparent"
                aria-hidden="true"
              />
            ) : (
              <Search className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            )}
            {isScanning ? "Memindai Peluang..." : "Cari Peluang Muatan Balik"}
          </button>
        }
      />

      {/* How the analysis works — accessible plain-language guide */}
      <details
        className={`${consolePanelClass} group`}
        open={data.recommendations.length === 0}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-[#18324B] select-none hover:bg-[#ECE7DA]/45 sm:min-h-0">
          <span className="flex items-center gap-2">
            <HelpCircle
              className="h-4 w-4 shrink-0 text-[#9A4B28]"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span>Bagaimana analisis bekerja?</span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-[#18324B]/65 transition-transform group-open:rotate-180"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </summary>
        <div className="border-t border-[#18324B]/12 px-4 py-4">
          <ol className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <li
                key={item.step}
                className="space-y-1 border-l-2 border-[#C8754D]/55 pl-3"
              >
                <p className="font-semibold text-[#18324B]">
                  {item.step}. {item.title}
                </p>
                <p className="leading-relaxed text-[#18324B]/72">
                  {item.detail}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </details>

      {/* Overview Statistics */}
      {overviewStats && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#18324B]/68">
            <span>
              Ringkasan untuk{" "}
              <strong className="font-semibold text-[#18324B]">
                {data.company.name}
              </strong>{" "}
              (
              {hasActiveFilters
                ? "mengikuti filter aktif"
                : "seluruh peluang tersimpan"}
              )
            </span>
          </div>

          <ConsoleMetricStrip
            items={[
              {
                label: "Total Peluang",
                value: overviewStats.total,
                note: "Rekomendasi tersimpan",
              },
              {
                label: "Perlu Ditinjau",
                value: overviewStats.pendingReview,
                note: "Belum diputuskan",
                accent: "navy",
              },
              {
                label: "Tertarik",
                value: overviewStats.accepted,
                note: "Ditandai untuk tindak lanjut",
                accent: "navy",
              },
              {
                label: "Perlu Perhatian",
                value:
                  overviewStats.evaluatedCount > 0
                    ? `${overviewStats.withRiskWarnings} / ${overviewStats.evaluatedCount}`
                    : "-",
                note:
                  overviewStats.evaluatedCount > 0
                    ? "Peluang dengan catatan operasional"
                    : "Pemeriksaan operasional tidak tersedia",
                accent:
                  overviewStats.withRiskWarnings > 0
                    ? "terracotta"
                    : "default",
              },
            ]}
          />
        </section>
      )}

      {/* Scan Controls & Filters */}
      <section className={`${consolePanelClass} space-y-4 p-5`}>
        <div className="flex flex-col gap-3 border-b border-[#18324B]/14 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#18324B]">
              Pemindaian Peluang Muatan Balik
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#18324B]/70">
              Pilih perjalanan yang ingin diperiksa, lalu jalankan pemindaian
              untuk mencocokkannya dengan permintaan pengiriman terbuka arah
              sebaliknya.
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center">
            <AppSelect
              value={scanTripId}
              onChange={(val) => setScanTripId(val)}
              disabled={isScanning}
              ariaLabel="Pilih cakupan perjalanan untuk dipindai"
              searchable
              searchPlaceholder="Cari rute perjalanan..."
              emptyMessage="Perjalanan tidak ditemukan."
              options={[
                {
                  value: "",
                  label: `Semua perjalanan memenuhi syarat (${eligibleTrips.length})`,
                },
                ...eligibleTrips.map((trip) => ({
                  value: trip.id,
                  label: `${trip.origin_location} → ${trip.destination_location}`,
                  description: formatBackhaulDateTime(trip.planned_departure_at),
                  keywords: `${trip.origin_location} ${trip.destination_location}`,
                })),
              ]}
              className="w-full sm:w-64"
              minMenuWidth={280}
            />

            <button
              type="button"
              disabled={isScanning}
              onClick={() => void handleRunScan()}
              className={`${consolePrimaryBtnClass} min-h-11 shrink-0 whitespace-nowrap text-xs sm:min-h-0`}
            >
              {isScanning ? "Memindai..." : "Jalankan Pemindaian"}
            </button>
          </div>
        </div>

        {/* Retrieval Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
            <AppSelect
              value={statusFilter}
              onChange={(val) => handleStatusFilterChange(val)}
              disabled={isRefreshing}
              ariaLabel="Filter status rekomendasi"
              options={BACKHAUL_STATUS_OPTIONS}
              placeholder="Semua status"
              className="w-full sm:w-44"
              minMenuWidth={195}
            />

            {knownModelVersions.length > 0 && (
              <AppSelect
                value={modelVersionFilter}
                onChange={(val) => handleModelVersionFilterChange(val)}
                disabled={isRefreshing}
                ariaLabel="Filter versi analisis"
                placeholder="Semua versi analisis"
                options={[
                  { value: "", label: "Semua versi analisis" },
                  ...knownModelVersions.map((ver) => ({
                    value: ver,
                    label: `Analisis versi ${ver}`,
                  })),
                ]}
                className="w-full sm:w-48"
                minMenuWidth={210}
              />
            )}

            {eligibleTrips.length > 0 && (
              <AppSelect
                value={tripFilter}
                onChange={(val) => handleTripFilterChange(val)}
                disabled={isRefreshing}
                ariaLabel="Filter berdasarkan perjalanan awal"
                searchable
                searchPlaceholder="Cari rute perjalanan..."
                emptyMessage="Perjalanan tidak ditemukan."
                placeholder="Semua perjalanan"
                options={[
                  { value: "", label: "Semua perjalanan" },
                  ...eligibleTrips.map((trip) => ({
                    value: trip.id,
                    label: `${trip.origin_location} → ${trip.destination_location}`,
                    description: formatBackhaulDateTime(trip.planned_departure_at),
                    keywords: `${trip.origin_location} ${trip.destination_location}`,
                  })),
                ]}
                className="w-full sm:w-56"
                minMenuWidth={260}
              />
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className={`${consoleSecondaryBtnClass} min-h-11 text-xs sm:min-h-0`}
              >
                Atur ulang filter
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => void applyFilters({})}
            className={`${consoleSecondaryBtnClass} min-h-11 text-xs sm:min-h-0`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
              strokeWidth={1.8}
              aria-hidden="true"
            />
            {isRefreshing ? "Memuat..." : "Muat Ulang"}
          </button>
        </div>
      </section>

      {/* Scan Outcome Banner */}
      {scanFeedback?.kind === "error" && (
        <ConsoleAlert tone="error" title="Pemindaian tidak dapat diselesaikan">
          <p className="text-xs">{scanFeedback.message}</p>
        </ConsoleAlert>
      )}

      {scanFeedback?.kind === "result" && (
        <ConsoleAlert
          tone={
            scanFeedback.data.ai_status === "scored"
              ? "success"
              : scanFeedback.data.ai_status === "no_candidates"
                ? "info"
                : "warning"
          }
          title={
            scanFeedback.data.ai_status === "scored"
              ? `Pemindaian selesai — ${scanFeedback.data.recommendations.length} peluang ditemukan atau diperbarui`
              : scanFeedback.data.ai_status === "no_candidates"
                ? "Belum ada peluang muatan balik yang cocok saat ini"
                : "Layanan analisis sedang tidak tersedia"
          }
          className="text-xs"
        >
          {scanFeedback.data.ai_status === "scored" && (
            <p>
              Perjalanan diperiksa:{" "}
              <strong>{scanFeedback.data.eligible_trips_scanned}</strong> ·
              Kandidat memenuhi syarat:{" "}
              <strong>{scanFeedback.data.eligible_candidates_count}</strong> ·
              Menggunakan analisis versi{" "}
              <strong>{scanFeedback.data.model_version}</strong>.
            </p>
          )}

          {scanFeedback.data.ai_status === "no_candidates" && (
            <p>
              Belum ditemukan permintaan muatan arah balik yang memenuhi
              kriteria rute, kapasitas kendaraan, inspeksi layak/perlu
              perhatian, dan jendela jadwal (
              {scanFeedback.data.eligible_trips_scanned} perjalanan diperiksa).
            </p>
          )}

          {scanFeedback.data.ai_status === "unavailable" && (
            <div className="space-y-1">
              <p>
                Pemindaian baru tidak dapat dijalankan karena layanan analisis
                sedang tidak dapat dijangkau. Daftar rekomendasi tersimpan
                sebelumnya tetap aman dan ditampilkan di bawah tanpa skor
                buatan.
              </p>
              {scanFeedback.data.message && (
                <p className="text-[11px] opacity-80">
                  Keterangan sistem: {scanFeedback.data.message}
                </p>
              )}
            </div>
          )}
        </ConsoleAlert>
      )}

      {/* List Refresh / Status Feedback Banners */}
      {listError && (
        <ConsoleAlert tone="error" className="text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Gagal memperbarui daftar peluang: {listError}</span>
            <button
              type="button"
              onClick={() => void applyFilters({})}
              className={consoleSecondaryBtnClass}
            >
              Coba Lagi
            </button>
          </div>
        </ConsoleAlert>
      )}

      {statusFeedback && !activeDetailRec && (
        <ConsoleAlert
          tone={statusFeedback.type === "success" ? "success" : "error"}
          className="text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{statusFeedback.message}</span>
            {statusFeedback.type === "success" && (
              <Link
                href="/dashboard/bookings"
                className="font-semibold underline hover:text-[#9A4B28]"
              >
                Buka Menu Booking
              </Link>
            )}
          </div>
        </ConsoleAlert>
      )}

      {/* Cross-version Isolation Notice */}
      {(data.ranking_mode === "separated_by_model_version" ||
        data.cross_version_score_comparison_blocked) && (
        <ConsoleAlert
          tone="info"
          title="Peringkat dipisahkan berdasarkan versi analisis"
          className="text-xs"
        >
          Daftar rekomendasi ini berasal dari lebih dari satu versi analisis (
          {data.model_versions_present.map((v) => `versi ${v}`).join(", ")}).
          Setiap versi menggunakan skala perhitungan tersendiri, sehingga urutan
          peringkat (#1, #2, ...) hanya dibandingkan di dalam kelompok versi
          yang sama.
        </ConsoleAlert>
      )}

      {/* Empty States or Grouped Recommendations */}
      {data.recommendations.length === 0 ? (
        hasActiveFilters ? (
          <section
            className={`${consolePanelClass} border-dashed p-8 text-center`}
          >
            <p className="text-base font-semibold text-[#18324B]">
              Tidak ada peluang yang sesuai dengan filter pilihan Anda.
            </p>
            <p className="mt-1 text-xs text-[#18324B]/68">
              Ubah atau atur ulang filter status, versi analisis, atau
              perjalanan untuk melihat peluang tersimpan lainnya.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className={`${consolePrimaryBtnClass} mt-4 min-h-11 sm:min-h-0`}
            >
              Atur Ulang Filter
            </button>
          </section>
        ) : (
          <section
            className={`${consolePanelClass} flex flex-col items-center border-dashed p-8 text-center`}
          >
            <Compass
              className="h-7 w-7 text-[#18324B]/45"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-base font-semibold text-[#18324B]">
              Belum ada rekomendasi muatan balik tersimpan
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-[#18324B]/68">
              Jalankan pemindaian untuk mencocokkan perjalanan terjadwal atau
              berjalan milik perusahaan Anda dengan permintaan muatan arah balik
              dari perusahaan lain.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => void handleRunScan()}
                className={`${consoleAccentBtnClass} min-h-11 sm:min-h-0`}
              >
                {isScanning ? "Memindai..." : "Cari Peluang Muatan Balik"}
              </button>
              <Link
                href="/dashboard/trips"
                className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-0`}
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
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/18 pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-[#18324B]">
                    Hasil Analisis — Versi {group.model_version}
                  </h2>
                  {!group.risk_flag_version && (
                    <span className="rounded-[4px] border border-[#18324B]/20 bg-[#ECE7DA] px-2 py-0.5 text-[11px] font-medium text-[#18324B]/78">
                      Tanpa pemeriksaan risiko otomatis
                    </span>
                  )}
                </div>
                <span className="text-xs font-medium text-[#18324B]/68">
                  {group.count} peluang (diurutkan di dalam versi ini)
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
    </div>
  );
}
