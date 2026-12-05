"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  fetchCurrentUser,
  loginUser,
  type AccountType,
} from "@/lib/api/auth";

function resolveDashboardPath(accountType: AccountType): string {
  switch (accountType) {
    case "company":
      return "/dashboard";
    case "driver":
      return "/dashboard";
    case "super_admin":
      return "/dashboard";
  }
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isJustRegistered = searchParams.get("registered") === "1";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage("Username atau email dan password wajib diisi.");
      return;
    }

    setIsSubmitting(true);

    const loginResult = await loginUser({
      identifier: trimmedIdentifier,
      password,
    });

    if (!loginResult.ok) {
      setIsSubmitting(false);
      setErrorMessage(loginResult.message);
      return;
    }

    setStatusMessage("Memverifikasi sesi pengguna...");
    const meResult = await fetchCurrentUser();

    if (!meResult.ok) {
      setIsSubmitting(false);
      setStatusMessage(null);
      setErrorMessage(
        meResult.message ||
          "Login berhasil, tetapi gagal memverifikasi sesi dari /api/auth/me."
      );
      return;
    }

    const targetPath = resolveDashboardPath(meResult.data.user.account_type);
    router.replace(targetPath);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {isJustRegistered && !errorMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          Akun perusahaan berhasil didaftarkan. Silakan masuk menggunakan username
          atau email dan password Anda.
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-300"
        >
          {statusMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor="login-identifier"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Username atau Email
          </label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            required
            disabled={isSubmitting}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="username atau admin@perusahaan.co.id"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Password
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={isSubmitting}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Masukkan password"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting && (
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          )}
          {isSubmitting ? "Memproses Login..." : "Masuk"}
        </button>
      </form>

      <p className="text-center text-sm text-zinc-600 dark:text-zinc-400">
        Belum punya akun perusahaan?{" "}
        <Link
          href="/register"
          className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
        >
          Daftar sekarang
        </Link>
      </p>
    </div>
  );
}
