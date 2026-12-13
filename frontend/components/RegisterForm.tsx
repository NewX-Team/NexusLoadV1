"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AuthTransitionLink,
  useAuthTransition,
} from "@/components/AuthTransitionContext";
import {
  AuthPasswordInput,
  getAuthInputClassName,
} from "@/components/AuthPasswordInput";
import { registerCompany } from "@/lib/api/auth";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RegisterField = "username" | "email" | "password" | "confirmPassword";
type FieldErrors = Partial<Record<RegisterField, string>>;

export function RegisterForm() {
  const router = useRouter();
  const authTransition = useAuthTransition();
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  function validateSingleField(
    field: RegisterField,
    values: {
      username: string;
      email: string;
      password: string;
      confirmPassword: string;
    }
  ): string | undefined {
    const trimmedUsername = values.username.trim();
    const trimmedEmail = values.email.trim().toLowerCase();

    switch (field) {
      case "username":
        if (trimmedUsername.length < 3 || trimmedUsername.length > 50) {
          return "Username harus terdiri dari 3 hingga 50 karakter.";
        }
        if (/\s/.test(trimmedUsername)) {
          return "Username tidak boleh mengandung spasi.";
        }
        return undefined;

      case "email":
        if (!EMAIL_REGEX.test(trimmedEmail)) {
          return "Masukkan alamat email yang valid.";
        }
        return undefined;

      case "password":
        if (values.password.length < 8 || values.password.length > 128) {
          return "Password minimal 8 karakter (maksimal 128 karakter).";
        }
        return undefined;

      case "confirmPassword":
        if (!values.confirmPassword) {
          return "Konfirmasi password wajib diisi.";
        }
        if (values.password !== values.confirmPassword) {
          return "Konfirmasi password tidak cocok dengan password.";
        }
        return undefined;
    }
  }

  function validateForm(): {
    errors: FieldErrors;
    firstError: string | null;
  } {
    const currentValues = { username, email, password, confirmPassword };
    const orderedFields: RegisterField[] = [
      "username",
      "email",
      "password",
      "confirmPassword",
    ];
    const errors: FieldErrors = {};
    let firstError: string | null = null;

    for (const field of orderedFields) {
      const err = validateSingleField(field, currentValues);
      if (err) {
        errors[field] = err;
        if (!firstError) {
          firstError = err;
        }
      }
    }

    return { errors, firstError };
  }

  function handleFieldBlur(field: RegisterField) {
    const err = validateSingleField(field, {
      username,
      email,
      password,
      confirmPassword,
    });
    setFieldErrors((prev) => {
      if (!err) {
        const next = { ...prev };
        delete next[field];
        return next;
      }
      return { ...prev, [field]: err };
    });
  }

  function clearFieldError(field: RegisterField) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || Boolean(successMessage)) return;

    setErrorMessage(null);
    setSuccessMessage(null);

    const { errors, firstError } = validateForm();
    setFieldErrors(errors);

    if (firstError) {
      setErrorMessage(firstError);
      return;
    }

    setIsSubmitting(true);

    const result = await registerCompany({
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password,
    });

    if (!result.ok) {
      setIsSubmitting(false);
      setErrorMessage(result.message);

      if (
        result.code === "USERNAME_ALREADY_EXISTS" ||
        result.code === "INVALID_USERNAME"
      ) {
        setFieldErrors((prev) => ({ ...prev, username: result.message }));
      } else if (
        result.code === "EMAIL_ALREADY_EXISTS" ||
        result.code === "INVALID_EMAIL"
      ) {
        setFieldErrors((prev) => ({ ...prev, email: result.message }));
      } else if (result.code === "INVALID_PASSWORD") {
        setFieldErrors((prev) => ({ ...prev, password: result.message }));
      }
      return;
    }

    setIsSubmitting(false);
    setSuccessMessage(
      "Registrasi akun perusahaan berhasil. Mengarahkan ke halaman login..."
    );

    redirectTimerRef.current = setTimeout(() => {
      if (authTransition) {
        authTransition.navigateAuth("/login?registered=1");
      } else {
        router.push("/login?registered=1");
      }
    }, 800);
  }

  const isFormLocked = isSubmitting || Boolean(successMessage);

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-[#18324B]/20 bg-[#ECE7DA] px-4 py-3 text-xs leading-relaxed text-[#18324B]/85">
        Pendaftaran publik hanya tersedia untuk akun{" "}
        <span className="font-semibold text-[#18324B]">
          Perusahaan (Company)
        </span>
        . Akun Pengemudi didaftarkan oleh perusahaan melalui sistem internal.
        Setelah masuk, Anda akan melengkapi profil perusahaan dan dokumen
        verifikasi.
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-[#9E3E1F]/40 bg-[#C8754D]/12 px-4 py-3 text-sm font-medium text-[#7C2D12]"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-[#18324B]/25 bg-[#18324B]/8 px-4 py-3 text-sm font-medium text-[#18324B]"
        >
          <span
            className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#C8754D]"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6" noValidate>
        <fieldset disabled={isFormLocked} className="space-y-4">
          <legend className="mb-1 flex w-full items-center gap-2 border-b border-[#18324B]/12 pb-2 text-xs font-semibold uppercase tracking-[0.1em] text-[#18324B]/70">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[#C8754D]"
              aria-hidden="true"
            />
            <span>1. Identitas Akun</span>
          </legend>

          <div>
            <label
              htmlFor="register-username"
              className="block text-sm font-semibold text-[#18324B]"
            >
              Username
            </label>
            <input
              id="register-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              disabled={isFormLocked}
              aria-invalid={Boolean(fieldErrors.username)}
              aria-describedby={
                fieldErrors.username
                  ? "register-username-error"
                  : "register-username-hint"
              }
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                clearFieldError("username");
              }}
              onBlur={() => handleFieldBlur("username")}
              placeholder="contoh: pt_nusantara_logistik"
              className={`mt-1.5 ${getAuthInputClassName(Boolean(fieldErrors.username))}`}
            />
            {fieldErrors.username ? (
              <p
                id="register-username-error"
                className="mt-1.5 text-xs font-medium text-[#8C3318]"
              >
                {fieldErrors.username}
              </p>
            ) : (
              <p
                id="register-username-hint"
                className="mt-1.5 text-xs text-[#18324B]/60"
              >
                3–50 karakter tanpa spasi.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-sm font-semibold text-[#18324B]"
            >
              Email
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={isFormLocked}
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={
                fieldErrors.email
                  ? "register-email-error"
                  : "register-email-hint"
              }
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
              onBlur={() => handleFieldBlur("email")}
              placeholder="admin@perusahaan.co.id"
              className={`mt-1.5 ${getAuthInputClassName(Boolean(fieldErrors.email))}`}
            />
            {fieldErrors.email ? (
              <p
                id="register-email-error"
                className="mt-1.5 text-xs font-medium text-[#8C3318]"
              >
                {fieldErrors.email}
              </p>
            ) : (
              <p
                id="register-email-hint"
                className="mt-1.5 text-xs text-[#18324B]/60"
              >
                Gunakan email resmi pengelola akun perusahaan.
              </p>
            )}
          </div>
        </fieldset>

        <fieldset disabled={isFormLocked} className="space-y-4">
          <legend className="mb-1 flex w-full items-center gap-2 border-b border-[#18324B]/12 pb-2 text-xs font-semibold uppercase tracking-[0.1em] text-[#18324B]/70">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[#C8754D]"
              aria-hidden="true"
            />
            <span>2. Keamanan Password</span>
          </legend>

          <AuthPasswordInput
            id="register-password"
            name="password"
            label="Password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              const nextPassword = e.target.value;
              setPassword(nextPassword);
              clearFieldError("password");
              if (confirmPassword && nextPassword === confirmPassword) {
                clearFieldError("confirmPassword");
              }
            }}
            onBlur={() => handleFieldBlur("password")}
            placeholder="Minimal 8 karakter"
            disabled={isFormLocked}
            error={fieldErrors.password}
            hint="Minimal 8 karakter (maksimal 128 karakter)."
          />

          <AuthPasswordInput
            id="register-confirm-password"
            name="confirmPassword"
            label="Konfirmasi Password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              clearFieldError("confirmPassword");
            }}
            onBlur={() => handleFieldBlur("confirmPassword")}
            placeholder="Ulangi password"
            disabled={isFormLocked}
            error={fieldErrors.confirmPassword}
          />
        </fieldset>

        <button
          type="submit"
          disabled={isFormLocked}
          className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-[#18324B] px-5 py-3 text-sm font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-65"
        >
          {isSubmitting && (
            <span
              className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#F4F1E8] border-t-transparent"
              aria-hidden="true"
            />
          )}
          <span>
            {isSubmitting ? "Mendaftarkan Akun..." : "Daftar Akun Perusahaan"}
          </span>
        </button>
      </form>

      <div className="border-t border-[#18324B]/14 pt-5">
        <p className="text-sm text-[#18324B]/80">
          Sudah memiliki akun?{" "}
          <AuthTransitionLink
            href="/login"
            className="font-semibold text-[#9A4B28] underline decoration-[#C8754D]/60 underline-offset-4 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
          >
            Masuk di sini
          </AuthTransitionLink>
        </p>
      </div>
    </div>
  );
}
