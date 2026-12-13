"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Search, Users } from "lucide-react";
import { fetchCurrentUser } from "@/lib/api/auth";
import {
  fetchDrivers,
  formatLicenseTypeLabel,
  updateDriverStatus,
  type DriverRecord,
  type DriversListData,
} from "@/lib/api/drivers";
import { DriverFormModal } from "@/components/DriverFormModal";
import { DriverDetailModal } from "@/components/DriverDetailModal";
import { AppSelect, type AppSelectOption } from "@/components/AppSelect";
import {
  ConsoleAlert,
  ConsoleGateCard,
  ConsoleMetricStrip,
  ConsolePageHeader,
  VerificationStatusTag,
  consoleAccentBtnClass,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const DRIVER_STATUS_OPTIONS: AppSelectOption[] = [
  { value: "", label: "Semua Status" },
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Nonaktif" },
];

type DriversGateState =
  | { status: "loading" }
  | { status: "needs_onboarding" }
  | { status: "not_verified"; verificationStatus: string }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string }
  | { status: "ready"; data: DriversListData };

export function DriversContent() {
  const router = useRouter();
  const [gateState, setGateState] = useState<DriversGateState>({
    status: "loading",
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    driver: DriverRecord | null;
  }>({ open: false, mode: "create", driver: null });

  const [detailDriver, setDetailDriver] = useState<DriverRecord | null>(null);

  const loadDrivers = useCallback(
    async (search: string, status: string, signal?: AbortSignal) => {
      const res = await fetchDrivers({ search, status }, signal);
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
        if (res.code === "COMPANY_NOT_VERIFIED") {
          setGateState({
            status: "not_verified",
            verificationStatus: "pending",
          });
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
          message: "Manajemen pengemudi hanya tersedia untuk akun Company.",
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
          status: "not_verified",
          verificationStatus: meRes.data.company_membership.verification_status,
        });
        return;
      }

      void loadDrivers("", "", controller.signal);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [loadDrivers, router]);

  async function handleFilterSubmit(
    nextSearch = searchQuery,
    nextStatus = statusFilter
  ) {
    setIsRefreshing(true);
    setActionError(null);
    await loadDrivers(nextSearch, nextStatus);
    setIsRefreshing(false);
  }

  async function handleQuickToggleStatus(driver: DriverRecord) {
    setActionError(null);
    const nextStatus = driver.is_active ? "inactive" : "active";
    const res = await updateDriverStatus(driver.id, nextStatus);

    if (!res.ok) {
      setActionError(res.message);
      return;
    }

    await handleFilterSubmit();
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center py-12">
        <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memuat manajemen pengemudi...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Profil Perusahaan Belum Dilengkapi"
          description="Lengkapi profil perusahaan dan selesaikan proses verifikasi sebelum mengelola akun pengemudi."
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

  if (gateState.status === "not_verified") {
    return (
      <div className="py-8">
        <ConsoleGateCard
          tone="warning"
          title="Perusahaan Belum Terverifikasi"
          description="Hanya perusahaan yang sudah berstatus verified oleh Super Admin yang dapat membuat dan mengelola akun Pengemudi."
          badge={<VerificationStatusTag status={gateState.verificationStatus} />}
          actions={
            <Link href="/dashboard" className={consoleAccentBtnClass}>
              Kembali ke Dashboard Verifikasi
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
          title="Akses Ditolak"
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

  const { company, summary, drivers } = gateState.data;

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow={company.name}
        title="Manajemen Pengemudi (Driver)"
        description="Daftarkan akun pengemudi, kelola data SIM, serta aktif/nonaktifkan akses login pengemudi perusahaan Anda."
        actions={
          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", driver: null })
            }
            className={consoleAccentBtnClass}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Tambah Driver
          </button>
        }
      />

      <ConsoleMetricStrip
        items={[
          {
            label: "Total Pengemudi",
            value: summary.total,
            note: "Akun terdaftar",
          },
          {
            label: "Pengemudi Aktif",
            value: summary.active,
            note: "Dapat ditugaskan ke trip",
            accent: "navy",
          },
          {
            label: "Pengemudi Nonaktif",
            value: summary.inactive,
            note: "Akses login ditangguhkan",
            accent: summary.inactive > 0 ? "terracotta" : "default",
          },
        ]}
      />

      <section className={`${consolePanelClass} p-5`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleFilterSubmit();
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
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
              placeholder="Cari nama pengemudi atau nomor SIM..."
              aria-label="Cari pengemudi atau nomor SIM"
              className={`${consoleInputClass} pl-9`}
            />
          </div>

          <AppSelect
            ariaLabel="Filter status akun pengemudi"
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              void handleFilterSubmit(searchQuery, val);
            }}
            options={DRIVER_STATUS_OPTIONS}
            placeholder="Semua Status"
            className="sm:w-48"
            minMenuWidth={192}
          />

          <button
            type="submit"
            disabled={isRefreshing}
            className={consolePrimaryBtnClass}
          >
            {isRefreshing ? "Mencari..." : "Cari"}
          </button>
        </form>

        {actionError && (
          <ConsoleAlert tone="error" className="mt-4">
            {actionError}
          </ConsoleAlert>
        )}

        {drivers.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 px-6 py-10 text-center">
            <Users
              className="h-7 w-7 text-[#18324B]/45"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-[#18324B]">
              {searchQuery || statusFilter
                ? "Tidak ada pengemudi yang sesuai dengan filter pencarian."
                : "Belum ada pengemudi yang terdaftar di perusahaan Anda."}
            </p>
            <p className="mt-1 text-xs text-[#18324B]/65">
              Klik tombol &ldquo;Tambah Driver&rdquo; untuk membuat akun
              pengemudi pertama.
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#18324B]/16 bg-[#ECE7DA]/65 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                  <th className="px-3 py-2.5">Nama Lengkap</th>
                  <th className="px-3 py-2.5">Akun</th>
                  <th className="px-3 py-2.5">Telepon</th>
                  <th className="px-3 py-2.5">SIM</th>
                  <th className="px-3 py-2.5">Berlaku Hingga</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18324B]/12">
                {drivers.map((driver) => (
                  <tr
                    key={driver.id}
                    className="transition-colors hover:bg-[#ECE7DA]/45"
                  >
                    <td className="px-3 py-3 font-semibold text-[#18324B]">
                      {driver.full_name}
                    </td>
                    <td className="px-3 py-3 text-xs text-[#18324B]/72">
                      <div className="font-mono font-semibold text-[#18324B]">
                        {driver.username}
                      </div>
                      <div>{driver.email}</div>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-[#18324B]/82">
                      {driver.phone_number}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <div className="font-mono font-semibold text-[#18324B]">
                        {driver.license_number}
                      </div>
                      <div className="text-[#18324B]/68">
                        {formatLicenseTypeLabel(driver.license_type)}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-[#18324B]/82">
                      {driver.license_expires_at}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-[4px] border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                          driver.is_active
                            ? "border-[#18324B]/35 bg-[#18324B] text-[#F4F1E8]"
                            : "border-[#18324B]/22 bg-[#ECE7DA] text-[#18324B]/75"
                        }`}
                      >
                        {driver.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailDriver(driver)}
                          className="min-h-11 cursor-pointer rounded-[6px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-1.5 text-xs font-semibold text-[#18324B] transition-colors hover:bg-[#ECE7DA] sm:min-h-0"
                        >
                          Detail
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFormModalState({
                              open: true,
                              mode: "edit",
                              driver,
                            })
                          }
                          className="min-h-11 cursor-pointer rounded-[6px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-3 py-1.5 text-xs font-semibold text-[#8C3F19] transition-colors hover:bg-[#C8754D]/22 sm:min-h-0"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickToggleStatus(driver)}
                          className={`min-h-11 cursor-pointer rounded-[6px] border px-3 py-1.5 text-xs font-semibold transition-colors sm:min-h-0 ${
                            driver.is_active
                              ? "border-[#8C3318]/45 bg-[#8C3318]/10 text-[#7C2D12] hover:bg-[#8C3318]/18"
                              : "border-[#18324B]/35 bg-[#18324B]/10 text-[#18324B] hover:bg-[#18324B]/18"
                          }`}
                        >
                          {driver.is_active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {formModalState.open && (
        <DriverFormModal
          mode={formModalState.mode}
          initialDriver={formModalState.driver}
          onClose={() =>
            setFormModalState({ open: false, mode: "create", driver: null })
          }
          onSuccess={() => {
            setFormModalState({ open: false, mode: "create", driver: null });
            void handleFilterSubmit();
          }}
        />
      )}

      {detailDriver && (
        <DriverDetailModal
          driverId={detailDriver.id}
          initialDriver={detailDriver}
          onClose={() => setDetailDriver(null)}
          onEdit={(driver) => {
            setDetailDriver(null);
            setFormModalState({ open: true, mode: "edit", driver });
          }}
          onStatusUpdated={() => {
            void handleFilterSubmit();
          }}
        />
      )}
    </div>
  );
}
