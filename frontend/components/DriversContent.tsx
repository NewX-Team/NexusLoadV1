"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, logoutUser } from "@/lib/api/auth";
import {
  fetchDrivers,
  formatLicenseTypeLabel,
  updateDriverStatus,
  type DriverRecord,
  type DriversListData,
} from "@/lib/api/drivers";
import { DriverFormModal } from "@/components/DriverFormModal";
import { DriverDetailModal } from "@/components/DriverDetailModal";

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
  const [isLoggingOut, setIsLoggingOut] = useState(false);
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

  async function handleLogout() {
    setIsLoggingOut(true);
    const res = await logoutUser();
    if (res.ok) {
      router.replace("/login");
      router.refresh();
      return;
    }
    setIsLoggingOut(false);
  }

  if (gateState.status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-6 py-4 text-sm font-medium text-zinc-700 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          Memuat manajemen pengemudi...
        </div>
      </div>
    );
  }

  if (gateState.status === "needs_onboarding") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-200 bg-white p-6 shadow-sm dark:border-amber-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
            Profil Perusahaan Belum Dilengkapi
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Lengkapi profil perusahaan dan selesaikan proses verifikasi sebelum
            mengelola akun pengemudi.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/onboarding/company"
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Lengkapi Profil Perusahaan
            </Link>
            <Link
              href="/dashboard"
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (gateState.status === "not_verified") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-lg space-y-4 rounded-2xl border border-amber-200 bg-white p-6 shadow-sm dark:border-amber-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
            Perusahaan Belum Terverifikasi
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Status perusahaan Anda saat ini adalah{" "}
            <span className="font-mono font-semibold">
              {gateState.verificationStatus}
            </span>
            . Hanya perusahaan yang sudah berstatus{" "}
            <span className="font-mono font-semibold">verified</span> oleh
            Super Admin yang dapat membuat dan mengelola akun Pengemudi.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Kembali ke Dashboard Verifikasi
          </Link>
        </div>
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Akses Ditolak
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300">
            {gateState.message}
          </p>
          <Link
            href="/dashboard"
            className="inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
          >
            Kembali ke Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { company, summary, drivers } = gateState.data;

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
                NL
              </span>
              <span>Nexus Load</span>
            </Link>
            <span className="text-xs text-zinc-400 dark:text-zinc-600">/</span>
            <Link
              href="/dashboard"
              className="text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Dashboard
            </Link>
            <span className="text-xs text-zinc-400 dark:text-zinc-600">/</span>
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Driver Management
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/fleet"
              className="rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Armada
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="cursor-pointer rounded-xl border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              {isLoggingOut ? "Keluar..." : "Logout"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 py-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              {company.name}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Manajemen Pengemudi (Driver)
            </h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Daftarkan akun pengemudi, kelola data SIM, serta aktif/nonaktifkan
              akses login pengemudi perusahaan Anda.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              setFormModalState({ open: true, mode: "create", driver: null })
            }
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            + Tambah Driver
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Total Pengemudi
            </p>
            <p className="mt-2 text-3xl font-bold text-zinc-950 dark:text-zinc-50">
              {summary.total}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-sm dark:border-emerald-900/60 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Pengemudi Aktif
            </p>
            <p className="mt-2 text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.active}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Pengemudi Nonaktif
            </p>
            <p className="mt-2 text-3xl font-bold text-zinc-600 dark:text-zinc-400">
              {summary.inactive}
            </p>
          </div>
        </div>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleFilterSubmit();
            }}
            className="flex flex-col gap-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama pengemudi atau nomor SIM..."
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />

            <select
              value={statusFilter}
              onChange={(e) => {
                const next = e.target.value;
                setStatusFilter(next);
                void handleFilterSubmit(searchQuery, next);
              }}
              className="rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>

            <button
              type="submit"
              disabled={isRefreshing}
              className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {isRefreshing ? "Mencari..." : "Cari"}
            </button>
          </form>

          {actionError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {actionError}
            </div>
          )}

          {drivers.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-200 p-10 text-center dark:border-zinc-800">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {searchQuery || statusFilter
                  ? "Tidak ada pengemudi yang sesuai dengan filter pencarian."
                  : "Belum ada pengemudi yang terdaftar di perusahaan Anda."}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Klik tombol &ldquo;+ Tambah Driver&rdquo; untuk membuat akun
                pengemudi pertama.
              </p>
            </div>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                    <th className="py-3 pr-4">Nama Lengkap</th>
                    <th className="py-3 pr-4">Akun</th>
                    <th className="py-3 pr-4">Telepon</th>
                    <th className="py-3 pr-4">SIM</th>
                    <th className="py-3 pr-4">Berlaku Hingga</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {drivers.map((driver) => (
                    <tr
                      key={driver.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-zinc-950/40"
                    >
                      <td className="py-3.5 pr-4 font-semibold text-zinc-950 dark:text-zinc-50">
                        {driver.full_name}
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-zinc-600 dark:text-zinc-400">
                        <div className="font-mono font-medium text-zinc-800 dark:text-zinc-200">
                          {driver.username}
                        </div>
                        <div>{driver.email}</div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                        {driver.phone_number}
                      </td>
                      <td className="py-3.5 pr-4 text-xs">
                        <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {driver.license_number}
                        </div>
                        <div className="text-zinc-500 dark:text-zinc-400">
                          {formatLicenseTypeLabel(driver.license_type)}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                        {driver.license_expires_at}
                      </td>
                      <td className="py-3.5 pr-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            driver.is_active
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                              : "bg-zinc-100 text-zinc-700 ring-1 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700"
                          }`}
                        >
                          {driver.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailDriver(driver)}
                            className="cursor-pointer rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200"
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
                            className="cursor-pointer rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQuickToggleStatus(driver)}
                            className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              driver.is_active
                                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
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
      </main>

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
