"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  createDriver,
  LICENSE_TYPE_OPTIONS,
  updateDriver,
  type DriverRecord,
  type LicenseType,
} from "@/lib/api/drivers";
import { AppSelect } from "@/components/AppSelect";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleInputClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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

      if (
        trimmedUsername.length < 3 ||
        trimmedUsername.length > 50 ||
        /\s/.test(trimmedUsername)
      ) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#9A4B28]">
              Akun & Lisensi Pengemudi
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-[#18324B]">
              {mode === "create"
                ? "Tambah Akun Pengemudi Baru"
                : "Edit Profil Pengemudi"}
            </h2>
            <p className="mt-1 text-xs text-[#18324B]/70">
              {mode === "create"
                ? "Akun driver dibuat aktif dengan role 'driver' dan terhubung ke perusahaan Anda."
                : "Perbarui informasi profil pengemudi (username & email akun tidak diubah di sini)."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        {errorMessage && (
          <ConsoleAlert tone="error" className="mt-4">
            {errorMessage}
          </ConsoleAlert>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          {mode === "create" && (
            <div className="space-y-4 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/72">
                Kredensial Login Driver
              </p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="driver-username"
                    className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
                  >
                    Username <span className="text-[#8C3318]">*</span>
                  </label>
                  <input
                    id="driver-username"
                    type="text"
                    required
                    disabled={isSubmitting}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="driver_budi"
                    className={`${consoleInputClass} mt-1.5 font-mono placeholder:font-sans`}
                  />
                </div>

                <div>
                  <label
                    htmlFor="driver-email"
                    className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
                  >
                    Email <span className="text-[#8C3318]">*</span>
                  </label>
                  <input
                    id="driver-email"
                    type="email"
                    required
                    disabled={isSubmitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="budi.driver@perusahaan.co.id"
                    className={`${consoleInputClass} mt-1.5`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="driver-password"
                  className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
                >
                  Password Awal (min. 8 karakter){" "}
                  <span className="text-[#8C3318]">*</span>
                </label>
                <input
                  id="driver-password"
                  type="password"
                  required
                  disabled={isSubmitting}
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className={`${consoleInputClass} mt-1.5`}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-full-name"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Nama Lengkap <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="driver-full-name"
                type="text"
                required
                disabled={isSubmitting}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Budi Santoso"
                className={`${consoleInputClass} mt-1.5`}
              />
            </div>

            <div>
              <label
                htmlFor="driver-phone"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Nomor Telepon <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="driver-phone"
                type="tel"
                required
                disabled={isSubmitting}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+62 812 3456 7890"
                className={`${consoleInputClass} mt-1.5 font-mono placeholder:font-sans`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="driver-license-number"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Nomor SIM <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="driver-license-number"
                type="text"
                required
                disabled={isSubmitting}
                value={licenseNumber}
                onChange={(e) => setLicenseNumber(e.target.value)}
                placeholder="1234-5678-9012"
                className={`${consoleInputClass} mt-1.5 font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label
                htmlFor="driver-license-expiry"
                className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
              >
                Berlaku Hingga <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="driver-license-expiry"
                type="date"
                required
                disabled={isSubmitting}
                value={licenseExpiresAt}
                onChange={(e) => setLicenseExpiresAt(e.target.value)}
                className={`${consoleInputClass} mt-1.5 font-mono`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="driver-license-type"
              className="block text-xs font-semibold uppercase tracking-[0.04em] text-[#18324B]"
            >
              Jenis SIM <span className="text-[#8C3318]">*</span>
            </label>
            <AppSelect
              id="driver-license-type"
              disabled={isSubmitting}
              value={licenseType}
              onChange={(val) => setLicenseType(val as LicenseType)}
              options={LICENSE_TYPE_OPTIONS}
              className="mt-1.5"
            />
          </div>

          <ConsoleAlert tone="info" title="Transparansi Pembagian Kontak Operasional">
            Nama lengkap, email akun, dan nomor telepon pengemudi akan dibagikan secara terbatas kepada perusahaan pemesan muatan setelah booking pada perjalanan yang ditugaskan disetujui (dan tetap dapat dilihat pada riwayat booking terkait). Nomor SIM, password, dan kredensial login tidak dibagikan.
          </ConsoleAlert>

          <div className="flex flex-col-reverse gap-3 border-t border-[#18324B]/14 pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className={consoleSecondaryBtnClass}
            >
              Batal
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className={consoleAccentBtnClass}
            >
              {isSubmitting && (
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#FBF9F4] border-t-transparent" />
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
