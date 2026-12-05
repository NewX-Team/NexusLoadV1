"use client";

import { useState, type FormEvent } from "react";
import {
  createDriver,
  LICENSE_TYPE_OPTIONS,
  updateDriver,
  type DriverRecord,
  type LicenseType,
} from "@/lib/api/drivers";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{6,30}$/;

interface DriverFormModalProps {
  mode: "create" | "edit";
  initialDriver?: DriverRecord | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function DriverFormModal({
  mode,
  initialDriver,
  onClose,
  onSuccess,
}: DriverFormModalProps) {
  const [username, setUsername] = useState(initialDriver?.username ?? "");
  const [email, setEmail] = useState(initialDriver?.email ?? "");
  const [initialPassword, setInitialPassword] = useState("");
  const [fullName, setFullName] = useState(initialDriver?.full_name ?? "");
  const [phoneNumber, setPhoneNumber] = useState(
    initialDriver?.phone_number ?? ""
  );
  const [licenseNumber, setLicenseNumber] = useState(
    initialDriver?.license_number ?? ""
  );
  const [licenseType, setLicenseType] = useState<LicenseType>(
    initialDriver?.license_type ?? "B1_UMUM"
  );
  const [licenseExpiresAt, setLicenseExpiresAt] = useState(
    initialDriver?.license_expires_at ?? ""
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function validateForm(): string | null {
    if (mode === "create") {
      const trimmedUsername = username.trim();
      const trimmedEmail = email.trim().toLowerCase();

      if (trimmedUsername.length < 3 || trimmedUsername.length > 50 || /\s/.test(trimmedUsername)) {
        return "Username harus terdiri dari 3 hingga 50 karakter tanpa spasi.";
      }

      if (!EMAIL_REGEX.test(trimmedEmail)) {
        return "Masukkan alamat email driver yang valid.";
      }

      if (initialPassword.length < 8 || initialPassword.length > 128) {
        return "Password awal minimal 8 karakter.";
      }
    }

    if (fullName.trim().length < 2 || fullName.trim().length > 150) {
      return "Nama lengkap harus terdiri dari 2 hingga 150 karakter.";
    }

    const trimmedPhone = phoneNumber.trim();
    const digitCount = trimmedPhone.replace(/\D/g, "").length;
    if (!PHONE_REGEX.test(trimmedPhone) || digitCount < 6) {
      return "Masukkan nomor telepon pengemudi yang valid.";
    }

    if (licenseNumber.trim().length < 4 || licenseNumber.trim().length > 50) {
      return "Nomor SIM harus terdiri dari 4 hingga 50 karakter.";
    }

    if (!licenseExpiresAt) {
      return "Tanggal kedaluwarsa SIM wajib diisi.";
    }

    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);

    const result =
      mode === "create"
        ? await createDriver({
            username: username.trim(),
            email: email.trim().toLowerCase(),
            initial_password: initialPassword,
            full_name: fullName.trim(),
            phone_number: phoneNumber.trim(),
            license_number: licenseNumber.trim().toUpperCase(),
            license_type: licenseType,
            license_expires_at: licenseExpiresAt,
          })
        : await updateDriver(initialDriver!.id, {
            full_name: fullName.trim(),
            phone_number: phoneNumber.trim(),
            license_number: licenseNumber.trim().toUpperCase(),
            license_type: licenseType,
            license_expires_at: licenseExpiresAt,
          });

    if (!result.ok) {
      setIsSubmitting(false);
      setErrorMessage(result.message);
      return;
    }

    setIsSubmitting(false);
    onSuccess();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-950 dark:text-zinc-50">
              {mode === "create"
                ? "Tambah Akun Pengemudi Baru"
                : "Edit Profil Pengemudi"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {mode === "create"
                ? "Akun driver dibuat aktif dengan role 'driver' dan terhubung ke perusahaan Anda."
                : "Perbarui informasi profil pengemudi (username & email akun tidak diubah di sini)."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
            aria-label="Tutup modal"
          >
            ✕
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          {mode === "create" && (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-950/50">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Kredensial Login Driver
              </p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="driver-username"
                    className="block text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    Username <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="driver-username"
                    type="text"
                    required
                    disabled={isSubmitting}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="driver_budi"
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="driver-email"
                    className="block text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  >
                    Email <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="driver-email"
                    type="email"
                    required
                    disabled={isSubmitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="budi.driver@perusahaan.co.id"
                    className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="driver-password"
                  className="block text-xs font-medium text-zinc-800 dark:text-zinc-200"
                >
                  Password Awal (min. 8 karakter){" "}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  id="driver-password"
                  type="password"
                  required
                  disabled={isSubmitting}
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-full-name"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                id="driver-full-name"
                type="text"
                required
                disabled={isSubmitting}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Budi Santoso"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="driver-phone"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Nomor Telepon <span className="text-rose-600">*</span>
              </label>
              <input
                id="driver-phone"
                type="tel"
                required
                disabled={isSubmitting}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+62 812 3456 7890"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-license-number"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Nomor SIM <span className="text-rose-600">*</span>
              </label>
              <input
                id="driver-license-number"
                type="text"
                required
                disabled={isSubmitting}
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
                placeholder="1234-5678-9012"
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm uppercase text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>

            <div>
              <label
                htmlFor="driver-license-expiry"
                className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
              >
                Berlaku Hingga <span className="text-rose-600">*</span>
              </label>
              <input
                id="driver-license-expiry"
                type="date"
                required
                disabled={isSubmitting}
                value={licenseExpiresAt}
                onChange={(e) => setLicenseExpiresAt(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="driver-license-type"
              className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
            >
              Jenis SIM <span className="text-rose-600">*</span>
            </label>
            <select
              id="driver-license-type"
              disabled={isSubmitting}
              value={licenseType}
              onChange={(e) => setLicenseType(e.target.value as LicenseType)}
              className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              {LICENSE_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:justify-end dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && (
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              )}
              {isSubmitting
                ? "Menyimpan..."
                : mode === "create"
                  ? "Buat Akun Driver"
                  : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
