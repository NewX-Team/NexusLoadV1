"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ClipboardCheck,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  Truck,
} from "lucide-react";
import {
  fetchAdminCompanies,
  fetchAdminCompanyDetail,
  fetchAdminVehicleInspections,
  recordAdminVehicleInspection,
  type AdminCompanyDetailData,
  type AdminCompanyListItem,
  type AdminCompanyVehicle,
} from "@/lib/api/admin";
import type {
  OfficialVehicleInspectionResult,
  VehicleInspectionRecord,
} from "@/lib/api/vehicles";
import {
  OFFICIAL_INSPECTION_OPTIONS,
  formatAdminDate,
  formatAdminDateTime,
  formatCompanyVerificationHuman,
  formatInspectionStatusAdmin,
} from "@/lib/admin/humanize";
import {
  InspectionStatusBadge,
  OperationalStatusBadge,
} from "@/components/VehicleStatusBadges";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleMetricStrip,
  ConsolePageHeader,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const ADMIN_INSPECTION_FILTER_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Kondisi" },
  { value: "unknown", label: "Belum Diinspeksi" },
  { value: "fit", label: "Layak Jalan" },
  { value: "needs_attention", label: "Perlu Perhatian" },
  { value: "not_roadworthy", label: "Tidak Layak Jalan" },
];

const ADMIN_OFFICIAL_INSPECTION_OPTIONS: AppSelectOption[] =
  OFFICIAL_INSPECTION_OPTIONS.map((opt) => ({
    value: opt.value,
    label: opt.label,
    description: opt.impactDescription,
  }));

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function AdminInspectionsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlCompanyId = searchParams.get("companyId")?.trim() || "";
  const urlVehicleId = searchParams.get("vehicleId")?.trim() || "";

  const [companies, setCompanies] = useState<AdminCompanyListItem[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState(urlCompanyId);
  const [isLoadingCompanies, setIsLoadingCompanies] = useState(true);
  const [companiesError, setCompaniesError] = useState<string | null>(null);

  const [companyDetail, setCompanyDetail] =
    useState<AdminCompanyDetailData | null>(null);
  const [isLoadingFleet, setIsLoadingFleet] = useState(false);
  const [fleetError, setFleetError] = useState<string | null>(null);

  const [inspectionFilter, setInspectionFilter] = useState<string>("");
  const [plateSearch, setPlateSearch] = useState<string>("");
  const [selectedVehicleId, setSelectedVehicleId] = useState(urlVehicleId);

  const [inspections, setInspections] = useState<VehicleInspectionRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [inspectionDate, setInspectionDate] = useState(getTodayDateString);
  const [conditionStatus, setConditionStatus] =
    useState<OfficialVehicleInspectionResult>("fit");
  const [findings, setFindings] = useState("");
  const [recommendedAction, setRecommendedAction] = useState("");
  const [nextInspectionDate, setNextInspectionDate] = useState("");
  const [confirmUnroadworthy, setConfirmUnroadworthy] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [refreshToken, setRefreshToken] = useState(0);

  // 1. Load companies roster
  useEffect(() => {
    const controller = new AbortController();
    fetchAdminCompanies({}, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setCompaniesError(res.message);
        setIsLoadingCompanies(false);
        return;
      }

      setCompanies(res.data.companies);
      setIsLoadingCompanies(false);

      if (res.data.companies.length > 0) {
        const hasUrlCompany =
          urlCompanyId &&
          res.data.companies.some((company) => company.id === urlCompanyId);
        const fallbackId = hasUrlCompany
          ? urlCompanyId
          : res.data.companies[0].id;
        setSelectedCompanyId((prev) => {
          if (prev && res.data.companies.some((c) => c.id === prev)) {
            return prev;
          }
          return fallbackId;
        });
      }
    });
    return () => controller.abort();
  }, [urlCompanyId, refreshToken, router]);

  // 2. Load selected company's fleet & latest inspections
  const fetchSelectedCompanyFleet = useCallback(
    async (companyId: string, signal?: AbortSignal) => {
      if (!companyId) return;
      setFleetError(null);
      const res = await fetchAdminCompanyDetail(companyId, signal);
      if (signal?.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setFleetError(res.message);
        setCompanyDetail(null);
        setIsLoadingFleet(false);
        return;
      }

      setCompanyDetail(res.data);
      setIsLoadingFleet(false);
      setSelectedVehicleId((prev) => {
        if (prev && res.data.vehicles.some((v) => v.id === prev)) {
          return prev;
        }
        if (urlVehicleId && res.data.vehicles.some((v) => v.id === urlVehicleId)) {
          return urlVehicleId;
        }
        return res.data.vehicles[0]?.id ?? "";
      });
    },
    [router, urlVehicleId]
  );

  useEffect(() => {
    if (!selectedCompanyId) return;
    const controller = new AbortController();
    fetchAdminCompanyDetail(selectedCompanyId, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          router.replace("/login");
          return;
        }
        setFleetError(res.message);
        setCompanyDetail(null);
        setIsLoadingFleet(false);
        return;
      }
      setCompanyDetail(res.data);
      setIsLoadingFleet(false);
      setSelectedVehicleId((prev) => {
        if (prev && res.data.vehicles.some((v) => v.id === prev)) {
          return prev;
        }
        if (urlVehicleId && res.data.vehicles.some((v) => v.id === urlVehicleId)) {
          return urlVehicleId;
        }
        return res.data.vehicles[0]?.id ?? "";
      });
    });
    return () => controller.abort();
  }, [selectedCompanyId, refreshToken, router, urlVehicleId]);

  // 3. Load chronological inspection history for selected vehicle
  useEffect(() => {
    if (!selectedVehicleId) return;
    const controller = new AbortController();
    fetchAdminVehicleInspections(selectedVehicleId, controller.signal).then(
      (res) => {
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setHistoryError(res.message);
          setInspections([]);
          setIsLoadingHistory(false);
          return;
        }
        setInspections(res.data.inspections);
        setIsLoadingHistory(false);
      }
    );
    return () => controller.abort();
  }, [selectedVehicleId, refreshToken]);

  const allVehicles: AdminCompanyVehicle[] = useMemo(() => {
    if (!companyDetail || !Array.isArray(companyDetail.vehicles)) return [];
    return companyDetail.vehicles;
  }, [companyDetail]);

  const inspectionCounts = useMemo(() => {
    const counts = {
      unknown: 0,
      fit: 0,
      needs_attention: 0,
      not_roadworthy: 0,
    };
    for (const v of allVehicles) {
      if (v.inspection_status === "fit") counts.fit += 1;
      else if (v.inspection_status === "needs_attention")
        counts.needs_attention += 1;
      else if (v.inspection_status === "not_roadworthy")
        counts.not_roadworthy += 1;
      else counts.unknown += 1;
    }
    return counts;
  }, [allVehicles]);

  const filteredVehicles = useMemo(() => {
    const query = plateSearch.trim().toLowerCase();
    return allVehicles.filter((vehicle) => {
      if (inspectionFilter && vehicle.inspection_status !== inspectionFilter) {
        return false;
      }
      if (!query) return true;
      return (
        vehicle.plate_number.toLowerCase().includes(query) ||
        vehicle.vehicle_type.toLowerCase().includes(query)
      );
    });
  }, [allVehicles, inspectionFilter, plateSearch]);

  const selectedVehicle = useMemo(
    () => allVehicles.find((v) => v.id === selectedVehicleId) ?? null,
    [allVehicles, selectedVehicleId]
  );

  function handleSelectCompany(nextCompanyId: string) {
    setSelectedCompanyId(nextCompanyId);
    setSelectedVehicleId("");
    setInspections([]);
    setSubmitError(null);
    setSubmitSuccess(null);
    setConfirmUnroadworthy(false);
    setFleetError(null);
    setIsLoadingFleet(true);
    router.replace(
      nextCompanyId
        ? `/admin/inspections?companyId=${encodeURIComponent(nextCompanyId)}`
        : "/admin/inspections"
    );
  }

  function handleSelectVehicle(nextVehicleId: string) {
    setSelectedVehicleId(nextVehicleId);
    setHistoryError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    setConfirmUnroadworthy(false);
    setIsLoadingHistory(true);
  }

  function resetFormFields() {
    setInspectionDate(getTodayDateString());
    setConditionStatus("fit");
    setFindings("");
    setRecommendedAction("");
    setNextInspectionDate("");
    setConfirmUnroadworthy(false);
    setSubmitError(null);
  }

  async function submitInspection() {
    if (!selectedVehicle) return;
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!inspectionDate.trim()) {
      setSubmitError("Tanggal inspeksi wajib diisi.");
      return;
    }
    if (nextInspectionDate.trim() && nextInspectionDate < inspectionDate) {
      setSubmitError(
        "Jadwal inspeksi berikutnya tidak boleh lebih awal dari tanggal inspeksi saat ini."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await recordAdminVehicleInspection(selectedVehicle.id, {
        inspection_date: inspectionDate,
        condition_status: conditionStatus,
        findings: findings.trim() || undefined,
        recommended_action: recommendedAction.trim() || undefined,
        next_inspection_date: nextInspectionDate.trim() || undefined,
      });

      if (!res.ok) {
        setSubmitError(res.message);
        return;
      }

      setInspections((prev) => [res.data.inspection, ...prev]);
      setSubmitSuccess(
        `Hasil inspeksi kendaraan ${res.data.vehicle.plate_number} berhasil dicatat.`
      );
      setFindings("");
      setRecommendedAction("");
      setNextInspectionDate("");
      setConfirmUnroadworthy(false);

      if (selectedCompanyId) {
        await fetchSelectedCompanyFleet(selectedCompanyId);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    if (!inspectionDate.trim()) {
      setSubmitError("Tanggal inspeksi wajib diisi.");
      return;
    }
    if (nextInspectionDate.trim() && nextInspectionDate < inspectionDate) {
      setSubmitError(
        "Jadwal inspeksi berikutnya tidak boleh lebih awal dari tanggal inspeksi saat ini."
      );
      return;
    }

    if (conditionStatus === "not_roadworthy" && !confirmUnroadworthy) {
      setConfirmUnroadworthy(true);
      return;
    }

    void submitInspection();
  }

  const selectedOptionMeta =
    OFFICIAL_INSPECTION_OPTIONS.find((opt) => opt.value === conditionStatus) ??
    OFFICIAL_INSPECTION_OPTIONS[0];

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Otoritas Keselamatan Armada"
        title="Inspeksi Kendaraan"
        description="Periksa status kelayakan jalan armada per perusahaan, catat hasil inspeksi resmi secara append-only, dan tinjau riwayat pemeriksaan teknis sebelumnya."
        actions={
          <button
            type="button"
            onClick={() => {
              setIsLoadingCompanies(true);
              if (selectedCompanyId) setIsLoadingFleet(true);
              setRefreshToken((prev) => prev + 1);
            }}
            disabled={isLoadingCompanies || isLoadingFleet}
            className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                isLoadingCompanies || isLoadingFleet ? "animate-spin" : ""
              }`}
              strokeWidth={1.8}
            />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {companiesError && (
        <ConsoleAlert tone="error" title="Gagal Memuat Daftar Perusahaan">
          {companiesError}
        </ConsoleAlert>
      )}

      {/* Company selector & vehicle filters */}
      <section className={`${consolePanelClass} p-4 sm:p-5`}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="admin-inspections-company"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Perusahaan Pemilik Armada
            </label>
            <AppSelect
              id="admin-inspections-company"
              value={selectedCompanyId}
              disabled={isLoadingCompanies || companies.length === 0}
              onChange={(val) => handleSelectCompany(val)}
              searchable
              searchPlaceholder="Cari nama perusahaan..."
              emptyMessage="Perusahaan tidak ditemukan."
              placeholder="Belum ada perusahaan terdaftar"
              options={companies.map((company) => {
                const verificationLabel = formatCompanyVerificationHuman(
                  company.verification_status
                ).label;
                return {
                  value: company.id,
                  label: company.name,
                  description: `Verifikasi: ${verificationLabel}`,
                  keywords: `${company.name} ${verificationLabel}`,
                };
              })}
              minMenuWidth={280}
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="admin-inspections-status"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Filter Kondisi Inspeksi
            </label>
            <AppSelect
              id="admin-inspections-status"
              value={inspectionFilter}
              onChange={(val) => setInspectionFilter(val)}
              options={ADMIN_INSPECTION_FILTER_OPTIONS}
              placeholder="Semua Kondisi"
              minMenuWidth={210}
            />
          </div>

          <div className="md:col-span-4">
            <label
              htmlFor="admin-inspections-search"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Cari Nomor Polisi / Jenis Kendaraan
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#18324B]/48"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <input
                id="admin-inspections-search"
                type="search"
                value={plateSearch}
                onChange={(e) => setPlateSearch(e.target.value)}
                placeholder="Contoh: B 9123 KLA atau Fuso..."
                className={`${consoleInputClass} min-h-11 pl-9 sm:min-h-10`}
              />
            </div>
          </div>
        </div>

        {companyDetail && (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#18324B]/12 pt-3 text-xs text-[#18324B]/74">
            <span>
              Menampilkan armada milik{" "}
              <span className="font-bold text-[#18324B]">
                {companyDetail.company.name}
              </span>{" "}
              ({allVehicles.length} kendaraan terdaftar)
            </span>
            <Link
              href={`/admin/companies/detail?id=${encodeURIComponent(
                companyDetail.company.id
              )}`}
              className="inline-flex items-center gap-1 font-semibold text-[#18324B] hover:text-[#9A4B28] hover:underline"
            >
              <span>Lihat Profil &amp; Dokumen Perusahaan</span>
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.8} />
            </Link>
          </div>
        )}
      </section>

      {/* Fleet Inspection Status Breakdown (Strictly separated from Operational Status) */}
      <ConsoleMetricStrip
        items={[
          {
            label: "Belum Diinspeksi",
            value: isLoadingFleet ? "-" : inspectionCounts.unknown,
            note: "Menunggu inspeksi perdana",
          },
          {
            label: "Layak Jalan",
            value: isLoadingFleet ? "-" : inspectionCounts.fit,
            note: "Memenuhi standar keselamatan",
            accent: "navy",
          },
          {
            label: "Perlu Perhatian",
            value: isLoadingFleet ? "-" : inspectionCounts.needs_attention,
            note: "Terdapat catatan tindak lanjut",
            accent: inspectionCounts.needs_attention > 0 ? "terracotta" : "default",
          },
          {
            label: "Tidak Layak Jalan",
            value: isLoadingFleet ? "-" : inspectionCounts.not_roadworthy,
            note: "Dikecualikan dari muatan balik",
            accent: inspectionCounts.not_roadworthy > 0 ? "danger" : "default",
          },
        ]}
      />

      {fleetError && (
        <ConsoleAlert tone="error" title="Gagal Memuat Armada Perusahaan">
          {fleetError}
        </ConsoleAlert>
      )}

      {/* Master-Detail Vehicle Inspection Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        {/* Vehicle List */}
        <section className={`${consolePanelClass} overflow-hidden xl:col-span-7`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8]/55 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-[#C8754D]" strokeWidth={1.8} />
              <h2 className="text-sm font-bold text-[#18324B]">
                Daftar Kendaraan ({filteredVehicles.length})
              </h2>
            </div>
            <span className="text-[11px] text-[#18324B]/64">
              Pilih kendaraan untuk memeriksa atau mencatat inspeksi
            </span>
          </div>

          {isLoadingFleet || isLoadingCompanies ? (
            <div className="flex items-center gap-3 px-5 py-12 text-sm text-[#18324B]/72">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
              <span>Memuat daftar kendaraan...</span>
            </div>
          ) : filteredVehicles.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-semibold text-[#18324B]">
                {allVehicles.length === 0
                  ? "Perusahaan terpilih belum memiliki kendaraan terdaftar."
                  : "Tidak ada kendaraan yang cocok dengan filter inspeksi."}
              </p>
              {(inspectionFilter || plateSearch) && (
                <button
                  type="button"
                  onClick={() => {
                    setInspectionFilter("");
                    setPlateSearch("");
                  }}
                  className={`${consoleSecondaryBtnClass} mt-4 min-h-11 sm:min-h-10`}
                >
                  Reset Filter Kendaraan
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="min-w-full divide-y divide-[#18324B]/12 text-left text-xs">
                  <thead className="bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Nomor Polisi &amp; Jenis
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Operasional
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Kondisi Inspeksi
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Inspeksi Terakhir
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Pilih
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#18324B]/10 bg-[#FBF9F4]">
                    {filteredVehicles.map((vehicle) => {
                      const isSelected = vehicle.id === selectedVehicleId;
                      return (
                        <tr
                          key={vehicle.id}
                          className={`transition-colors ${
                            isSelected
                              ? "bg-[#ECE7DA]/80"
                              : "hover:bg-[#F4F1E8]/60"
                          }`}
                        >
                          <td className="px-4 py-3.5">
                            <p className="font-mono text-sm font-bold text-[#18324B]">
                              {vehicle.plate_number}
                            </p>
                            <p className="text-[#18324B]/68">
                              {vehicle.vehicle_type} ·{" "}
                              {vehicle.max_weight_kg.toLocaleString("id-ID")} kg
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <OperationalStatusBadge status={vehicle.status} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <InspectionStatusBadge
                              status={vehicle.inspection_status}
                            />
                            <p className="mt-1 text-[11px] text-[#18324B]/62">
                              {vehicle.inspections_count} catatan
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-[#18324B]/75">
                            {vehicle.latest_inspection ? (
                              <div>
                                <p className="font-mono font-semibold text-[#18324B]">
                                  {formatAdminDate(
                                    vehicle.latest_inspection.inspection_date
                                  )}
                                </p>
                                <p className="text-[11px] text-[#18324B]/62">
                                  {vehicle.latest_inspection
                                    .inspected_by_username || "Super Admin"}
                                </p>
                              </div>
                            ) : (
                              <span className="text-[#18324B]/55">
                                Belum ada
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleSelectVehicle(vehicle.id)}
                              className={`inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                isSelected
                                  ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                                  : "border-[#18324B]/24 bg-[#F4F1E8] text-[#18324B] hover:bg-[#ECE7DA]"
                              }`}
                            >
                              {isSelected ? "Dipilih" : "Periksa"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile card-list */}
              <div className="divide-y divide-[#18324B]/12 md:hidden">
                {filteredVehicles.map((vehicle) => {
                  const isSelected = vehicle.id === selectedVehicleId;
                  return (
                    <div
                      key={vehicle.id}
                      className={`space-y-3 p-4 ${
                        isSelected ? "bg-[#ECE7DA]/65" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#18324B]">
                            {vehicle.plate_number}
                          </p>
                          <p className="text-xs text-[#18324B]/70">
                            {vehicle.vehicle_type} ·{" "}
                            {vehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                            {vehicle.max_volume_m3} m³
                          </p>
                        </div>
                        <InspectionStatusBadge
                          status={vehicle.inspection_status}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-[#18324B]/65">Operasional:</span>
                          <OperationalStatusBadge status={vehicle.status} />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectVehicle(vehicle.id)}
                          className={`${
                            isSelected
                              ? consolePrimaryBtnClass
                              : consoleSecondaryBtnClass
                          } min-h-11 px-4`}
                        >
                          {isSelected
                            ? "Sedang Dipilih"
                            : "Pilih & Catat Inspeksi"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Inspection Detail + Record Form + Chronological History */}
        <section className="space-y-5 xl:col-span-5">
          {!selectedVehicle ? (
            <div className={`${consolePanelClass} p-6 text-center text-sm text-[#18324B]/72`}>
              Pilih salah satu kendaraan dari daftar untuk melihat riwayat dan mencatat hasil inspeksi resmi.
            </div>
          ) : (
            <>
              <div className={`${consolePanelClass} space-y-4 p-5`}>
                <div className="border-b border-[#18324B]/12 pb-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
                    Kendaraan Terpilih
                  </p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-mono text-lg font-bold text-[#18324B]">
                      {selectedVehicle.plate_number}
                    </h2>
                    <InspectionStatusBadge
                      status={selectedVehicle.inspection_status}
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-[#18324B]/70">
                    {selectedVehicle.vehicle_type} ·{" "}
                    {selectedVehicle.max_weight_kg.toLocaleString("id-ID")} kg /{" "}
                    {selectedVehicle.max_volume_m3} m³
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-[4px] border border-[#18324B]/14 bg-[#F4F1E8] p-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                      Status Operasional
                    </p>
                    <div className="mt-1.5">
                      <OperationalStatusBadge status={selectedVehicle.status} />
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                      Dampak Kondisi Inspeksi
                    </p>
                    <p className="mt-1 leading-relaxed text-[#18324B]/78">
                      {
                        formatInspectionStatusAdmin(
                          selectedVehicle.inspection_status
                        ).impactSummary
                      }
                    </p>
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5 pt-1">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck
                      className="h-4 w-4 text-[#C8754D]"
                      strokeWidth={1.8}
                    />
                    <h3 className="text-sm font-bold text-[#18324B]">
                      Catat Hasil Inspeksi Baru
                    </h3>
                  </div>

                  {submitError && (
                    <ConsoleAlert tone="error">{submitError}</ConsoleAlert>
                  )}
                  {submitSuccess && (
                    <ConsoleAlert tone="success">{submitSuccess}</ConsoleAlert>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="page-inspection-date"
                        className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                      >
                        Tanggal Inspeksi{" "}
                        <span className="text-[#8C3318]">*</span>
                      </label>
                      <input
                        id="page-inspection-date"
                        type="date"
                        required
                        value={inspectionDate}
                        onChange={(e) => {
                          setInspectionDate(e.target.value);
                          setConfirmUnroadworthy(false);
                        }}
                        className={consoleInputClass}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="page-inspection-condition"
                        className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                      >
                        Hasil Kondisi Resmi{" "}
                        <span className="text-[#8C3318]">*</span>
                      </label>
                      <AppSelect
                        id="page-inspection-condition"
                        value={conditionStatus}
                        onChange={(val) => {
                          setConditionStatus(
                            val as OfficialVehicleInspectionResult
                          );
                          setConfirmUnroadworthy(false);
                        }}
                        options={ADMIN_OFFICIAL_INSPECTION_OPTIONS}
                        minMenuWidth={280}
                      />
                    </div>
                  </div>

                  <p className="rounded-[4px] border border-[#18324B]/14 bg-[#F4F1E8]/70 px-3 py-2 text-xs text-[#18324B]/78">
                    <span className="font-semibold text-[#18324B]">
                      Dampak &ldquo;{selectedOptionMeta.label}&rdquo;:{" "}
                    </span>
                    {selectedOptionMeta.impactDescription}
                  </p>

                  <div>
                    <label
                      htmlFor="page-next-inspection-date"
                      className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                    >
                      Jadwal Inspeksi Berikutnya (Opsional)
                    </label>
                    <input
                      id="page-next-inspection-date"
                      type="date"
                      value={nextInspectionDate}
                      min={inspectionDate || undefined}
                      onChange={(e) => setNextInspectionDate(e.target.value)}
                      className={consoleInputClass}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="page-inspection-findings"
                      className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                    >
                      Catatan Temuan Teknis (Opsional)
                    </label>
                    <textarea
                      id="page-inspection-findings"
                      rows={2}
                      value={findings}
                      onChange={(e) => setFindings(e.target.value)}
                      placeholder="Tuliskan hasil pemeriksaan pengereman, ban, lampu, atau kondisi bak..."
                      className={consoleInputClass}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="page-inspection-action"
                      className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                    >
                      Rekomendasi Tindakan (Opsional)
                    </label>
                    <textarea
                      id="page-inspection-action"
                      rows={2}
                      value={recommendedAction}
                      onChange={(e) => setRecommendedAction(e.target.value)}
                      placeholder="Tindakan perbaikan atau servis berkala yang direkomendasikan..."
                      className={consoleInputClass}
                    />
                  </div>

                  {confirmUnroadworthy && (
                    <div
                      role="alert"
                      className="rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 p-3 text-xs text-[#7C2D12]"
                    >
                      <div className="flex items-start gap-2">
                        <ShieldAlert
                          className="mt-0.5 h-4 w-4 shrink-0 text-[#8C3318]"
                          strokeWidth={1.8}
                        />
                        <p className="leading-relaxed">
                          <span className="font-bold">Konfirmasi: </span>
                          Kendaraan{" "}
                          <span className="font-mono font-semibold">
                            {selectedVehicle.plate_number}
                          </span>{" "}
                          akan ditetapkan Tidak Layak Jalan dan dikeluarkan dari pencocokan muatan balik.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {confirmUnroadworthy ? (
                      <>
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className={`${consoleDangerBtnClass} min-h-11 flex-1 sm:min-h-10`}
                        >
                          {isSubmitting
                            ? "Menyimpan..."
                            : "Ya, Simpan Tidak Layak Jalan"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnroadworthy(false)}
                          disabled={isSubmitting}
                          className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className={`${
                            conditionStatus === "not_roadworthy"
                              ? consoleAccentBtnClass
                              : consolePrimaryBtnClass
                          } min-h-11 flex-1 sm:min-h-10`}
                        >
                          {isSubmitting
                            ? "Menyimpan..."
                            : conditionStatus === "not_roadworthy"
                            ? "Lanjutkan Konfirmasi"
                            : "Simpan Hasil Inspeksi"}
                        </button>
                        <button
                          type="button"
                          onClick={resetFormFields}
                          disabled={isSubmitting}
                          className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
                        >
                          Reset
                        </button>
                      </>
                    )}
                  </div>
                </form>
              </div>

              {/* Chronological Inspection History */}
              <div className={`${consolePanelClass} space-y-3 p-5`}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/12 pb-3">
                  <h3 className="text-sm font-bold text-[#18324B]">
                    Riwayat Inspeksi ({inspections.length})
                  </h3>
                  <span className="text-[11px] text-[#18324B]/62">
                    Kronologis terbaru · Append-Only
                  </span>
                </div>

                {isLoadingHistory ? (
                  <div className="flex items-center gap-2.5 py-6 text-xs text-[#18324B]/72">
                    <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                    <span>Memuat riwayat inspeksi...</span>
                  </div>
                ) : historyError ? (
                  <ConsoleAlert tone="error">{historyError}</ConsoleAlert>
                ) : inspections.length === 0 ? (
                  <p className="rounded-[4px] border border-dashed border-[#18324B]/24 bg-[#F4F1E8]/55 px-4 py-6 text-center text-xs text-[#18324B]/70">
                    Belum ada catatan inspeksi resmi untuk kendaraan ini.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {inspections.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-[4px] border border-[#18324B]/14 bg-[#F4F1E8]/55 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <InspectionStatusBadge
                              status={item.condition_status}
                            />
                            <span className="font-mono font-semibold text-[#18324B]">
                              {formatAdminDate(item.inspection_date)}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#18324B]/62">
                            {item.inspected_by_username || "Super Admin"} ·{" "}
                            {formatAdminDateTime(item.created_at)}
                          </span>
                        </div>
                        {item.findings && (
                          <p className="mt-1.5 leading-relaxed text-[#18324B]/82">
                            <span className="font-semibold">Temuan: </span>
                            {item.findings}
                          </p>
                        )}
                        {item.recommended_action && (
                          <p className="mt-1 leading-relaxed text-[#18324B]/82">
                            <span className="font-semibold">Rekomendasi: </span>
                            {item.recommended_action}
                          </p>
                        )}
                        {item.next_inspection_date && (
                          <p className="mt-1 text-[11px] font-medium text-[#9A4B28]">
                            Berikutnya:{" "}
                            <span className="font-mono">
                              {formatAdminDate(item.next_inspection_date)}
                            </span>
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
