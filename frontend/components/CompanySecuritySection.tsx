"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Mail, Shield, UserCheck } from "lucide-react";
import {
  changeAccountPassword,
  updateAccountCredentials,
  type AuthUser,
  type CompanyMembership,
} from "@/lib/api/auth";
import { formatAdminDateTime } from "@/lib/admin/humanize";
import {
  ConsoleAlert,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
} from "@/components/ConsolePrimitives";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CompanySecuritySectionProps {
  user: AuthUser;
  membership: CompanyMembership;
  onUserUpdated: () => void;
}

export function CompanySecuritySection({
  user,
  membership,
  onUserUpdated,
}: CompanySecuritySectionProps) {
  // Account credentials form (Username + Email Login)
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [accountCurrentPassword, setAccountCurrentPassword] = useState("");
  const [showAccountPassword, setShowAccountPassword] = useState(false);
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSuccess, setAccountSuccess] = useState<string | null>(null);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  async function handleAccountSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountError(null);
    setAccountSuccess(null);

    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedUsername.length < 3 || trimmedUsername.length > 50) {
      setAccountError("Username login harus terdiri dari 3 hingga 50 karakter.");
      return;
    }
    if (/\s/.test(trimmedUsername)) {
      setAccountError("Username login tidak boleh mengandung spasi.");
      return;
    }
    if (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 255) {
      setAccountError("Format email login tidak valid.");
      return;
    }
    if (!accountCurrentPassword) {
      setAccountError(
        "Masukkan kata sandi saat ini untuk mengonfirmasi perubahan akun."
      );
      return;
    }

    setIsSavingAccount(true);
    try {
      const res = await updateAccountCredentials({
        username: trimmedUsername,
        email: trimmedEmail,
        current_password: accountCurrentPassword,
      });

      if (!res.ok) {
        setAccountError(res.message);
        return;
      }

      setUsername(res.data.user.username);
      setEmail(res.data.user.email);
      setAccountCurrentPassword("");
      setAccountSuccess(
        "Username dan email login berhasil diperbarui. Anda dapat masuk menggunakan username atau email terbaru. Email kontak perusahaan tidak diubah."
      );
      onUserUpdated();
    } finally {
      setIsSavingAccount(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError(
        "Kata sandi saat ini, kata sandi baru, dan konfirmasi kata sandi baru wajib diisi."
      );
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError("Kata sandi baru harus terdiri dari 8 hingga 128 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Kata sandi baru harus berbeda dari kata sandi saat ini.");
      return;
    }

    setIsSavingPassword(true);
    try {
      const res = await changeAccountPassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });

      if (!res.ok) {
        setPasswordError(res.message);
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSuccess(
        "Kata sandi akun berhasil diperbarui. Gunakan kata sandi baru saat masuk kembali ke Nexus Load."
      );
      onUserUpdated();
    } finally {
      setIsSavingPassword(false);
    }
  }

  return (
    <div className="space-y-6">
      <ConsoleAlert tone="info" title="Pemisahan Email Login & Email Kontak Perusahaan">
        <p className="text-xs leading-relaxed">
          Kredensial di bawah ini hanya digunakan untuk masuk ke akun Anda pada platform Nexus Load (dapat menggunakan <span className="font-semibold">username</span> maupun <span className="font-semibold">email login</span>). Mengubah email login <span className="font-semibold">tidak mengubah</span> email kontak bisnis perusahaan (<span className="font-mono">{membership.contact_email || "-"}</span>).
        </p>
      </ConsoleAlert>

      {/* A. Informasi Akun */}
      <section className={`${consolePanelClass} p-5 sm:p-6`}>
        <div className="flex items-center gap-2 border-b border-[#18324B]/12 pb-3.5">
          <UserCheck
            className="h-4 w-4 text-[#C8754D]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[#18324B]">
            A. Informasi Akun Login
          </h2>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-[#18324B]/64">
              Username Login
            </dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-[#18324B]">
              {user.username}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#18324B]/64">
              Email Login Saat Ini
            </dt>
            <dd className="mt-1 break-all font-mono text-xs font-semibold text-[#18324B]">
              {user.email}
            </dd>
            <dd className="mt-0.5 text-[11px] text-[#18324B]/60">
              Belum tersedia verifikasi email otomatis.
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#18324B]/64">
              Jenis Akun &amp; Peran
            </dt>
            <dd className="mt-1 text-xs font-semibold text-[#18324B]">
              Perusahaan ·{" "}
              {membership.membership_type === "owner" ? "Owner" : "Member"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#18324B]/64">
              Akun Dibuat
            </dt>
            <dd className="mt-1 font-mono text-xs text-[#18324B]">
              {formatAdminDateTime(user.created_at)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#18324B]/64">
              Pembaruan Akun Terakhir
            </dt>
            <dd className="mt-1 font-mono text-xs text-[#18324B]">
              {formatAdminDateTime(user.updated_at)}
            </dd>
          </div>
        </dl>
      </section>

      {/* B. Ubah Username & Email Login */}
      <section className={`${consolePanelClass} p-5 sm:p-6`}>
        <div className="flex items-center gap-2 border-b border-[#18324B]/12 pb-3.5">
          <Mail
            className="h-4 w-4 text-[#C8754D]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-bold text-[#18324B]">
              B. Ubah Username &amp; Email Login
            </h2>
            <p className="mt-0.5 text-xs text-[#18324B]/70">
              Perubahan kredensial masuk memerlukan konfirmasi kata sandi Anda saat ini dan harus unik di platform.
            </p>
          </div>
        </div>

        <form onSubmit={handleAccountSubmit} className="mt-4 space-y-4">
          {accountError && (
            <ConsoleAlert tone="error">{accountError}</ConsoleAlert>
          )}
          {accountSuccess && (
            <ConsoleAlert tone="success">{accountSuccess}</ConsoleAlert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="security-login-username"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Username Login <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="security-login-username"
                type="text"
                required
                disabled={isSavingAccount}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className={`${consoleInputClass} min-h-11 sm:min-h-10`}
              />
              <p className="mt-1 text-[11px] text-[#18324B]/60">
                3–50 karakter tanpa spasi.
              </p>
            </div>

            <div>
              <label
                htmlFor="security-login-email"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Email Login <span className="text-[#8C3318]">*</span>
              </label>
              <input
                id="security-login-email"
                type="email"
                required
                disabled={isSavingAccount}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className={`${consoleInputClass} min-h-11 sm:min-h-10`}
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="security-account-current-password"
                className="mb-1.5 block text-xs font-semibold text-[#18324B]"
              >
                Konfirmasi Kata Sandi Saat Ini{" "}
                <span className="text-[#8C3318]">*</span>
              </label>
              <div className="relative max-w-md">
                <input
                  id="security-account-current-password"
                  type={showAccountPassword ? "text" : "password"}
                  required
                  disabled={isSavingAccount}
                  value={accountCurrentPassword}
                  onChange={(e) => setAccountCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi saat ini"
                  className={`${consoleInputClass} min-h-11 pr-10 sm:min-h-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowAccountPassword((v) => !v)}
                  aria-label={
                    showAccountPassword
                      ? "Sembunyikan kata sandi"
                      : "Tampilkan kata sandi"
                  }
                  className="absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center text-[#18324B]/65 hover:text-[#18324B]"
                >
                  {showAccountPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.8} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.8} />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-[#18324B]/12 pt-4">
            <button
              type="submit"
              disabled={isSavingAccount}
              className={`${consolePrimaryBtnClass} min-h-11 w-full sm:min-h-10 sm:w-auto`}
            >
              {isSavingAccount ? "Menyimpan..." : "Simpan Username & Email"}
            </button>
          </div>
        </form>
      </section>

      {/* C. Ubah Kata Sandi */}
      <section className={`${consolePanelClass} p-5 sm:p-6`}>
        <div className="flex items-center gap-2 border-b border-[#18324B]/12 pb-3.5">
          <KeyRound
            className="h-4 w-4 text-[#C8754D]"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-bold text-[#18324B]">
              C. Ubah Kata Sandi
            </h2>
            <p className="mt-0.5 text-xs text-[#18324B]/70">
              Gunakan kombinasi kata sandi minimal 8 karakter dan jaga kerahasiaannya.
            </p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="mt-4 max-w-lg space-y-4">
          {passwordError && (
            <ConsoleAlert tone="error">{passwordError}</ConsoleAlert>
          )}
          {passwordSuccess && (
            <ConsoleAlert tone="success">{passwordSuccess}</ConsoleAlert>
          )}

          <div>
            <label
              htmlFor="security-current-password"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Kata Sandi Saat Ini <span className="text-[#8C3318]">*</span>
            </label>
            <div className="relative">
              <input
                id="security-current-password"
                type={showCurrentPwd ? "text" : "password"}
                required
                disabled={isSavingPassword}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                className={`${consoleInputClass} min-h-11 pr-10 sm:min-h-10`}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPwd((v) => !v)}
                aria-label={
                  showCurrentPwd
                    ? "Sembunyikan kata sandi saat ini"
                    : "Tampilkan kata sandi saat ini"
                }
                className="absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center text-[#18324B]/65 hover:text-[#18324B]"
              >
                {showCurrentPwd ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.8} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.8} />
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="security-new-password"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Kata Sandi Baru <span className="text-[#8C3318]">*</span>
            </label>
            <div className="relative">
              <input
                id="security-new-password"
                type={showNewPwd ? "text" : "password"}
                required
                disabled={isSavingPassword}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                className={`${consoleInputClass} min-h-11 pr-10 sm:min-h-10`}
              />
              <button
                type="button"
                onClick={() => setShowNewPwd((v) => !v)}
                aria-label={
                  showNewPwd
                    ? "Sembunyikan kata sandi baru"
                    : "Tampilkan kata sandi baru"
                }
                className="absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center text-[#18324B]/65 hover:text-[#18324B]"
              >
                {showNewPwd ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.8} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.8} />
                )}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#18324B]/60">
              Minimal 8 karakter, maksimal 128 karakter.
            </p>
          </div>

          <div>
            <label
              htmlFor="security-confirm-password"
              className="mb-1.5 block text-xs font-semibold text-[#18324B]"
            >
              Konfirmasi Kata Sandi Baru{" "}
              <span className="text-[#8C3318]">*</span>
            </label>
            <div className="relative">
              <input
                id="security-confirm-password"
                type={showConfirmPwd ? "text" : "password"}
                required
                disabled={isSavingPassword}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className={`${consoleInputClass} min-h-11 pr-10 sm:min-h-10`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPwd((v) => !v)}
                aria-label={
                  showConfirmPwd
                    ? "Sembunyikan konfirmasi kata sandi baru"
                    : "Tampilkan konfirmasi kata sandi baru"
                }
                className="absolute inset-y-0 right-0 inline-flex w-10 cursor-pointer items-center justify-center text-[#18324B]/65 hover:text-[#18324B]"
              >
                {showConfirmPwd ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.8} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.8} />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[#18324B]/12 pt-4">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#18324B]/64">
              <Shield className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Disimpan terenkripsi</span>
            </span>
            <button
              type="submit"
              disabled={isSavingPassword}
              className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
            >
              {isSavingPassword ? "Memperbarui..." : "Perbarui Kata Sandi"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
