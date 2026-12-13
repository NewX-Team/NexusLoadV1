"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Building2, Edit3, ShieldAlert } from "lucide-react";
import {
  updateCompanyProfile,
  type CompanyMembershipRecord,
  type CompanyRecord,
} from "@/lib/api/company";
import { formatAdminDateTime } from "@/lib/admin/humanize";
import {
  ConsoleAlert,
  VerificationStatusTag,
  consoleInputClass,
  consolePanelClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

const SUGGESTED_INDUSTRIES = [
  "Logistik & Transportasi",
  "FMCG & Distribusi",
  "Manufaktur",
  "Pertanian & Pangan",
  "E-Commerce & Ritel",
  "Konstruksi & Material",
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{6,30}$/;

interface CompanyProfileSectionProps {
  company: CompanyRecord;
  membership: CompanyMembershipRecord;
  onProfileUpdated: (updatedCompany: CompanyRecord) => void;
}

export function CompanyProfileSection({
  company,
  membership,
  onProfileUpdated,
}: CompanyProfileSectionProps) {
  const [isEditing, setIsEditing] = useState(false);

  const [name, setName] = useState(company.name);
  const [industryCategory, setIndustryCategory] = useState(
    company.industry_category
  );
  const [description, setDescription] = useState(company.description ?? "");
  const [contactEmail, setContactEmail] = useState(company.contact_email ?? "");
  const [contactPhone, setContactPhone] = useState(company.contact_phone ?? "");
  const [address, setAddress] = useState(company.address);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isOwner = membership.membership_type === "owner";
  const isSuspended = company.verification_status === "suspended";
  const canEdit = isOwner && !isSuspended;

  const isVerified = company.verification_status === "verified";
  const willTriggerReverification =
    isEditing &&
    isVerified &&
    (name.trim() !== company.name ||
      industryCategory.trim() !== company.industry_category ||
      address.trim() !== company.address);

  function syncDraftFromCompany(source: CompanyRecord) {
    setName(source.name);
    setIndustryCategory(source.industry_category);
    setDescription(source.description ?? "");
    setContactEmail(source.contact_email ?? "");
    setContactPhone(source.contact_phone ?? "");
    setAddress(source.address);
  }

  function handleStartEdit() {
    if (!canEdit) return;
    syncDraftFromCompany(company);
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsEditing(true);
  }

  function handleCancelEdit() {
    syncDraftFromCompany(company);
    setErrorMessage(null);
    setIsEditing(false);
  }

  function validateForm(): string | null {
    const trimmedName = name.trim();
    const trimmedIndustry = industryCategory.trim();
    const trimmedAddress = address.trim();
    const trimmedEmail = contactEmail.trim();
    const trimmedPhone = contactPhone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 200) {
      return "Nama perusahaan harus terdiri dari 2 hingga 200 karakter.";
    }
    if (trimmedIndustry.length < 2 || trimmedIndustry.length > 100) {
      return "Kategori bisnis harus terdiri dari 2 hingga 100 karakter.";
    }
    if (trimmedAddress.length < 5) {
      return "Alamat lengkap perusahaan minimal 5 karakter.";
    }
    if (trimmedEmail.length > 0 && !EMAIL_REGEX.test(trimmedEmail)) {
      return "Format email kontak perusahaan tidak valid.";
    }
    if (trimmedPhone.length > 0) {
      const digitCount = trimmedPhone.replace(/\D/g, "").length;
      if (!PHONE_REGEX.test(trimmedPhone) || digitCount < 6) {
        return "Format nomor telepon perusahaan tidak valid (minimal 6 digit angka).";
      }
    }
    if (description.trim().length > 2000) {
      return "Deskripsi perusahaan maksimal 2.000 karakter.";
    }
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSaving(true);
    try {
      const res = await updateCompanyProfile({
        name: name.trim(),
        industry_category: industryCategory.trim(),
        description: description.trim() || undefined,
        contact_email: contactEmail.trim().toLowerCase() || undefined,
        contact_phone: contactPhone.trim() || undefined,
        address: address.trim(),
      });

      if (!res.ok) {
        setErrorMessage(res.message);
        return;
      }

      const updatedCompany = res.data.company;
      if (!updatedCompany) {
        setErrorMessage("Data perusahaan terbaru tidak diterima dari server.");
        return;
      }

      syncDraftFromCompany(updatedCompany);
      setIsEditing(false);
      setSuccessMessage(
        res.data.requires_reverification
          ? "Profil perusahaan berhasil disimpan. Karena terdapat perubahan pada identitas utama perusahaan (nama, kategori, atau alamat), status verifikasi kembali ke Menunggu Pemeriksaan untuk ditinjau ulang oleh Super Admin."
          : "Profil perusahaan berhasil disimpan dan diperbarui di database."
      );
      onProfileUpdated(updatedCompany);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className={`${consolePanelClass} p-5 sm:p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Building2
                className="h-4 w-4 text-[#C8754D]"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <h2 className="text-base font-bold text-[#18324B]">
                Profil Perusahaan
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#18324B]/72">
              Informasi resmi organisasi Anda yang digunakan pada penawaran armada, pengiriman muatan, dan pemeriksaan Super Admin.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <VerificationStatusTag status={company.verification_status} />
            {canEdit && !isEditing && (
              <button
                type="button"
                onClick={handleStartEdit}
                className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-9`}
              >
                <Edit3 className="h-3.5 w-3.5" strokeWidth={1.8} />
                <span>Edit Profil</span>
              </button>
            )}
          </div>
        </div>

        {!isOwner && (
          <ConsoleAlert tone="info" className="mt-4">
            <span className="text-xs">
              Anda masuk sebagai anggota (<span className="font-semibold">Member</span>). Hanya pemilik akun perusahaan (<span className="font-semibold">Owner</span>) yang dapat mengubah data profil perusahaan.
            </span>
          </ConsoleAlert>
        )}

        {isSuspended && (
          <ConsoleAlert tone="error" className="mt-4">
            <span className="text-xs">
              Perusahaan saat ini berstatus Ditangguhkan (<span className="font-mono">suspended</span>) sehingga pembaruan profil dinonaktifkan. Hubungi administrator platform untuk informasi lebih lanjut.
            </span>
          </ConsoleAlert>
        )}

        {successMessage && (
          <ConsoleAlert tone="success" title="Perubahan Disimpan" className="mt-4">
            <span className="text-xs leading-relaxed">{successMessage}</span>
          </ConsoleAlert>
        )}

        {errorMessage && (
          <ConsoleAlert tone="error" title="Gagal Memperbarui Profil" className="mt-4">
            <span className="text-xs">{errorMessage}</span>
          </ConsoleAlert>
        )}

        {!isEditing ? (
          /* Read-Only Mode */
          <div className="mt-5 divide-y divide-[#18324B]/12">
            {/* A. Identitas Perusahaan */}
            <div className="pb-5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                A. Identitas Perusahaan
              </h3>
              <dl className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-[#18324B]/64">
                    Nama Perusahaan
                  </dt>
                  <dd className="mt-1 font-semibold text-[#18324B]">
                    {company.name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-[#18324B]/64">
                    Kategori / Jenis Bisnis
                  </dt>
                  <dd className="mt-1 font-medium text-[#18324B]">
                    {company.industry_category}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-[#18324B]/64">
                    Deskripsi Operasional
                  </dt>
                  <dd className="mt-1 text-sm leading-relaxed text-[#18324B]/84">
                    {company.description ||
                      "Belum ada deskripsi operasional perusahaan."}
                  </dd>
                </div>
              </dl>
            </div>

            {/* B. Informasi Kontak */}
            <div className="py-5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                B. Informasi Kontak Perusahaan
              </h3>
              <dl className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-[#18324B]/64">
                    Email Kontak Bisnis
                  </dt>
                  <dd className="mt-1 break-all font-mono text-xs font-semibold text-[#18324B]">
                    {company.contact_email || "-"}
                  </dd>
                  <dd className="mt-0.5 text-[11px] text-[#18324B]/60">
                    Terpisah dari email login akun pribadi Anda.
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-[#18324B]/64">
                    Nomor Telepon Perusahaan
                  </dt>
                  <dd className="mt-1 font-mono text-xs font-semibold text-[#18324B]">
                    {company.contact_phone || "-"}
                  </dd>
                </div>
              </dl>
            </div>

            {/* C. Alamat Perusahaan */}
            <div className="py-5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                C. Alamat Perusahaan
              </h3>
              <dl className="mt-3 text-sm">
                <dt className="text-xs font-medium text-[#18324B]/64">
                  Alamat Lengkap Kantor / Pool
                </dt>
                <dd className="mt-1 leading-relaxed text-[#18324B]">
                  {company.address}
                </dd>
              </dl>
            </div>

            {/* D. Informasi Sistem & Verifikasi */}
            <div className="pt-5">
              <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                D. Status Keanggotaan &amp; Waktu Pembaruan
              </h3>
              <dl className="mt-3 grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-[#18324B]/62">Peran Keanggotaan</dt>
                  <dd className="mt-1 font-semibold text-[#18324B]">
                    {membership.membership_type === "owner"
                      ? "Pemilik Utama (Owner)"
                      : "Anggota (Member)"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">Terdaftar Sejak</dt>
                  <dd className="mt-1 font-mono font-medium text-[#18324B]">
                    {formatAdminDateTime(company.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#18324B]/62">Pembaruan Terakhir</dt>
                  <dd className="mt-1 font-mono font-medium text-[#18324B]">
                    {formatAdminDateTime(company.updated_at)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        ) : (
          /* Edit Mode */
          <form onSubmit={handleSubmit} className="mt-5 space-y-6">
            {isVerified && (
              <div
                role="status"
                className={`flex items-start gap-2.5 rounded-[6px] border px-3.5 py-3 text-xs leading-relaxed ${
                  willTriggerReverification
                    ? "border-[#C8754D] bg-[#C8754D]/14 text-[#7C2D12]"
                    : "border-[#18324B]/20 bg-[#F4F1E8] text-[#18324B]/82"
                }`}
              >
                {willTriggerReverification ? (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#9A4B28]"
                    strokeWidth={1.8}
                  />
                ) : (
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#18324B]"
                    strokeWidth={1.8}
                  />
                )}
                <div>
                  <p className="font-bold">
                    {willTriggerReverification
                      ? "Perubahan Ini Memicu Pemeriksaan Ulang Verifikasi"
                      : "Kebijakan Perubahan Profil Perusahaan Terverifikasi"}
                  </p>
                  <p className="mt-0.5">
                    Perubahan pada{" "}
                    <span className="font-semibold">
                      Email Kontak, Nomor Telepon, atau Deskripsi
                    </span>{" "}
                    tetap mempertahankan status Terverifikasi. Namun, mengubah{" "}
                    <span className="font-semibold">
                      Nama Perusahaan, Kategori Bisnis, atau Alamat
                    </span>{" "}
                    akan mengembalikan status ke Menunggu Pemeriksaan (
                    <span className="font-mono">under_review</span>) agar dapat
                    ditinjau ulang oleh Super Admin.
                  </p>
                </div>
              </div>
            )}

            {/* Identitas Perusahaan */}
            <fieldset className="space-y-4">
              <legend className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                A. Identitas Perusahaan
              </legend>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="profile-company-name"
                    className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                  >
                    Nama Perusahaan <span className="text-[#8C3318]">*</span>
                  </label>
                  <input
                    id="profile-company-name"
                    type="text"
                    required
                    disabled={isSaving}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: PT Logistik Nusantara Sejahtera"
                    className={`${consoleInputClass} min-h-11 sm:min-h-10`}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="profile-company-industry"
                    className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                  >
                    Kategori / Jenis Bisnis{" "}
                    <span className="text-[#8C3318]">*</span>
                  </label>
                  <input
                    id="profile-company-industry"
                    type="text"
                    required
                    disabled={isSaving}
                    value={industryCategory}
                    onChange={(e) => setIndustryCategory(e.target.value)}
                    placeholder="Contoh: Logistik & Transportasi"
                    className={`${consoleInputClass} min-h-11 sm:min-h-10`}
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SUGGESTED_INDUSTRIES.map((cat) => {
                      const active = industryCategory.trim() === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          disabled={isSaving}
                          onClick={() => setIndustryCategory(cat)}
                          className={`cursor-pointer rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                              : "border-[#18324B]/20 bg-[#F4F1E8] text-[#18324B]/78 hover:bg-[#ECE7DA]"
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="profile-company-description"
                    className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                  >
                    Deskripsi Perusahaan (Opsional)
                  </label>
                  <textarea
                    id="profile-company-description"
                    rows={3}
                    disabled={isSaving}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Ringkasan layanan angkutan, wilayah operasi, atau kebutuhan muatan perusahaan..."
                    className={consoleInputClass}
                  />
                </div>
              </div>
            </fieldset>

            {/* Informasi Kontak */}
            <fieldset className="space-y-4 border-t border-[#18324B]/12 pt-5">
              <legend className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                B. Informasi Kontak Perusahaan
              </legend>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="profile-contact-email"
                    className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                  >
                    Email Kontak Bisnis (Opsional)
                  </label>
                  <input
                    id="profile-contact-email"
                    type="email"
                    disabled={isSaving}
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="operasional@perusahaan.co.id"
                    className={`${consoleInputClass} min-h-11 sm:min-h-10`}
                  />
                  <p className="mt-1 text-[11px] text-[#18324B]/62">
                    Hanya untuk kontak bisnis perusahaan; tidak mengubah email login akun.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="profile-contact-phone"
                    className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                  >
                    Nomor Telepon Perusahaan (Opsional)
                  </label>
                  <input
                    id="profile-contact-phone"
                    type="text"
                    disabled={isSaving}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="021-5550100"
                    className={`${consoleInputClass} min-h-11 sm:min-h-10`}
                  />
                </div>
              </div>
            </fieldset>

            {/* Alamat Perusahaan */}
            <fieldset className="space-y-4 border-t border-[#18324B]/12 pt-5">
              <legend className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A4B28]">
                C. Alamat Perusahaan
              </legend>

              <div>
                <label
                  htmlFor="profile-company-address"
                  className="mb-1.5 block text-xs font-semibold text-[#18324B]"
                >
                  Alamat Lengkap Perusahaan{" "}
                  <span className="text-[#8C3318]">*</span>
                </label>
                <textarea
                  id="profile-company-address"
                  rows={2}
                  required
                  disabled={isSaving}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Jalan, nomor gedung/pool, kota/kabupaten, dan provinsi"
                  className={consoleInputClass}
                />
              </div>
            </fieldset>

            <div className="flex flex-col-reverse gap-2.5 border-t border-[#18324B]/12 pt-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={isSaving}
                className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-10`}
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
              >
                {isSaving ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
