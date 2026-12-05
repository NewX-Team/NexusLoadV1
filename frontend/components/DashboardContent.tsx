"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  fetchCurrentUser,
  logoutUser,
  type AccountType,
  type AuthMeData,
} from "@/lib/api/auth";

type DashboardState =
  | { status: "loading" }
  | { status: "authenticated"; profile: AuthMeData }
  | { status: "error"; message: string };

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  company: "Company (Perusahaan)",
  driver: "Driver (Pengemudi)",
  super_admin: "Super Admin",
};

const ACCOUNT_TYPE_BADGE_CLASS: Record<AccountType, string> = {
  company:
    "bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800",
  driver:
    "bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800",
  super_admin:
    "bg-purple-50 text-purple-700 ring-1 ring-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:ring-purple-800",
};

export function DashboardContent() {
  const router = useRouter();
  const [state, setState] = useState<DashboardState>({ status: "loading" });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const applySessionResult = useCallback(
    (result: Awaited<ReturnType<typeof fetchCurrentUser>>) => {
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          router.replace("/login");
          return;
        }

        setState({
          status: "error",
          message: result.message,
        });
        return;
      }

      setState({
        status: "authenticated",
        profile: result.data,
      });
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((result) => {
      if (!active || controller.signal.aborted) {
        return;
      }
      applySessionResult(result);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [applySessionResult]);

  async function handleRetry() {
    setState({ status: "loading" });
    const result = await fetchCurrentUser();
    applySessionResult(result);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setLogoutError(null);

    const result = await logoutUser();
    if (!result.ok) {
      setIsLoggingOut(false);
      setLogoutError(result.message);
      return;
    }

    router.replace("/login");
    router.refresh();
  }

  if (state.status === "loading") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-6 py-4 text-sm font-medium text-zinc-700 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          Memeriksa sesi autentikasi...
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-zinc-50 px-6 py-12 font-sans dark:bg-zinc-950">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900/70 dark:bg-zinc-900">
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
            Gagal Memuat Sesi
          </h1>
          <p className="text-sm text-rose-700 dark:text-rose-300">
            {state.message}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={handleRetry}
              className="cursor-pointer rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Coba Lagi
            </button>
            <Link
              href="/login"
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Ke Halaman Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { user, company_membership, driver_profile, profile_completed, profile_message } =
    state.profile;

  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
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
            <span className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
              Dashboard Sementara
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${ACCOUNT_TYPE_BADGE_CLASS[user.account_type]}`}
            >
              {ACCOUNT_TYPE_LABELS[user.account_type]}
            </span>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {isLoggingOut ? "Keluar..." : "Logout"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-6 py-10">
        {logoutError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {logoutError}
          </div>
        )}

        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Sesi Terautentikasi
              </p>
              <h1 className="mt-1 text-2xl font-bold text-zinc-950 dark:text-zinc-50">
                Selamat datang, {user.username}
              </h1>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Dashboard sementara untuk memverifikasi identitas akun dan sesi
                cookie HttpOnly dari backend.
              </p>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-zinc-100 bg-zinc-50/80 p-4 sm:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div>
              <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Username
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {user.username}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Email
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {user.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Account Type
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {user.account_type}
              </dd>
            </div>
          </dl>
        </section>

        {user.account_type === "company" && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
              Informasi Perusahaan (Company Membership)
            </h2>

            {company_membership ? (
              <dl className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Nama Perusahaan
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {company_membership.company_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Peran Keanggotaan
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {company_membership.membership_type}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Kategori Industri
                  </dt>
                  <dd className="mt-1 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {company_membership.industry_category}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Status Verifikasi
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {company_membership.verification_status}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/70 dark:bg-amber-950/30">
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Profil Perusahaan Belum Dilengkapi
                </p>
                <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                  {profile_message ||
                    "Akun Company Anda belum terhubung ke data perusahaan (company_members). Fitur pembuatan profil perusahaan akan ditambahkan pada tahap berikutnya."}
                </p>
                <p className="mt-2 font-mono text-xs text-amber-700 dark:text-amber-400">
                  Status: {profile_completed ? "completed" : "company_profile_incomplete"}
                </p>
              </div>
            )}
          </section>
        )}

        {user.account_type === "driver" && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
              Informasi Pengemudi (Driver Profile)
            </h2>

            {driver_profile ? (
              <dl className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-950/60">
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Nama Lengkap
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {driver_profile.full_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Perusahaan
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {driver_profile.company_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Jenis SIM
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {driver_profile.license_type}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                    Nomor Telepon
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {driver_profile.phone_number}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
                Profil pengemudi belum tersedia.
              </p>
            )}
          </section>
        )}

        {user.account_type === "super_admin" && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
              Workspace Super Admin (Sementara)
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              Anda masuk sebagai <span className="font-semibold">super_admin</span>.
              Panel verifikasi perusahaan, dokumen, dan inspeksi akan dibangun pada
              tahap berikutnya.
            </p>
          </section>
        )}

        <footer className="border-t border-zinc-200 pt-4 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          Catatan: Pemeriksaan sesi di halaman ini hanya untuk tampilan UI. Seluruh
          otorisasi dan validasi hak akses tetap ditegakkan oleh backend Express.js.
        </footer>
      </main>
    </div>
  );
}
