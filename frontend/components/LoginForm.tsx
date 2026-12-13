"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthTransitionLink } from "@/components/AuthTransitionContext";
import {
  AuthPasswordInput,
  getAuthInputClassName,
} from "@/components/AuthPasswordInput";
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

  const [identifierError, setIdentifierError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedIdentifier = identifier.trim();
    const nextIdentifierError = !trimmedIdentifier
      ? "Username atau email wajib diisi."
      : null;
    const nextPasswordError = !password ? "Password wajib diisi." : null;

    setIdentifierError(nextIdentifierError);
    setPasswordError(nextPasswordError);

    if (nextIdentifierError || nextPasswordError) {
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
          className="flex items-start gap-3 rounded-lg border border-[#18324B]/25 bg-[#ECE7DA] px-4 py-3 text-sm text-[#18324B]"
        >
          <span
            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#C8754D]"
            aria-hidden="true"
          />
          <span>
            Akun perusahaan berhasil didaftarkan. Silakan masuk menggunakan
            username atau email dan password Anda.
          </span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-[#9E3E1F]/40 bg-[#C8754D]/12 px-4 py-3 text-sm font-medium text-[#7C2D12]"
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg border border-[#18324B]/25 bg-[#18324B]/8 px-4 py-3 text-sm font-medium text-[#18324B]"
        >
          {statusMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div>
          <label
            htmlFor="login-identifier"
            className="block text-sm font-semibold text-[#18324B]"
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
            aria-invalid={Boolean(identifierError)}
            aria-describedby={
              identifierError ? "login-identifier-error" : "login-identifier-hint"
            }
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              if (identifierError) setIdentifierError(null);
            }}
            placeholder="username atau admin@perusahaan.co.id"
            className={`mt-1.5 ${getAuthInputClassName(Boolean(identifierError))}`}
          />
          {identifierError ? (
            <p
              id="login-identifier-error"
              className="mt-1.5 text-xs font-medium text-[#8C3318]"
            >
              {identifierError}
            </p>
          ) : (
            <p
              id="login-identifier-hint"
              className="mt-1.5 text-xs text-[#18324B]/60"
            >
              Masuk dengan username atau email yang terdaftar.
            </p>
          )}
        </div>

        <AuthPasswordInput
          id="login-password"
          name="password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) setPasswordError(null);
          }}
          placeholder="Masukkan password"
          disabled={isSubmitting}
          error={passwordError}
        />

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-[#18324B] px-5 py-3 text-sm font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-65"
        >
          {isSubmitting && (
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#F4F1E8] border-t-transparent"
              aria-hidden="true"
            />
          )}
          <span>{isSubmitting ? "Memproses Login..." : "Masuk"}</span>
        </button>
      </form>

      <div className="space-y-3 border-t border-[#18324B]/14 pt-5">
        <p className="text-sm text-[#18324B]/80">
          Belum punya akun perusahaan?{" "}
          <AuthTransitionLink
            href="/register"
            className="font-semibold text-[#9A4B28] underline decoration-[#C8754D]/60 underline-offset-4 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
          >
            Daftar sekarang
          </AuthTransitionLink>
        </p>

        <p className="text-xs leading-relaxed text-[#18324B]/62">
          Akun Pengemudi didaftarkan oleh perusahaan pengelola melalui dashboard
          internal dan masuk melalui halaman ini menggunakan kredensial yang
          diberikan.
        </p>
      </div>
    </div>
  );
}
