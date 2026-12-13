"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, type AuthUser } from "@/lib/api/auth";
import { createCompanyProfile } from "@/lib/api/company";
import {
  ConsoleAlert,
  consoleInputClass,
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

type OnboardingGateState =
  | { status: "checking" }
  | { status: "ready"; user: AuthUser }
  | { status: "forbidden"; message: string }
  | { status: "error"; message: string };

export function CompanyOnboardingForm() {
  const router = useRouter();
  const [gateState, setGateState] = useState<OnboardingGateState>({
    status: "checking",
  });

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [industryCategory, setIndustryCategory] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [address, setAddress] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((result) => {
      if (!active || controller.signal.aborted) {
        return;
      }

      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          router.replace("/login");
          return;
        }

        setGateState({
          status: "error",
          message: result.message,
        });
        return;
      }

      if (result.data.user.account_type !== "company") {
        setGateState({
          status: "forbidden",
          message:
            "Halaman onboarding perusahaan hanya dapat diakses oleh akun Company.",
        });
        return;
      }

      if (result.data.profile_status !== "company_profile_incomplete") {
        router.replace("/dashboard");
        return;
      }

      setGateState({
        status: "ready",
        user: result.data.user,
      });
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [router]);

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
      return "Kategori industri harus terdiri dari 2 hingga 100 karakter.";
    }

    if (trimmedAddress.length < 5) {
      return "Alamat perusahaan minimal 5 karakter.";
    }

    if (trimmedEmail.length > 0 && !EMAIL_REGEX.test(trimmedEmail)) {
      return "Format email perusahaan tidak valid.";
    }

    if (trimmedPhone.length > 0) {
      const digitCount = trimmedPhone.replace(/\D/g, "").length;
      if (!PHONE_REGEX.test(trimmedPhone) || digitCount < 6) {
        return "Format nomor telepon perusahaan tidak valid.";
      }
    }

    if (description.trim().length > 2000) {
      return "Deskripsi maksimal 2000 karakter.";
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

    setIsSubmitting(true);

    const result = await createCompanyProfile({
      name: name.trim(),
      description: description.trim() || undefined,
      industry_category: industryCategory.trim(),
      contact_email: contactEmail.trim().toLowerCase() || undefined,
      contact_phone: contactPhone.trim() || undefined,
      address: address.trim(),
    });

    if (!result.ok) {
      setIsSubmitting(false);
      setErrorMessage(result.message);
      return;
    }

    setIsSubmitting(false);
    setSuccessMessage(
      "Profil perusahaan berhasil dibuat. Mengarahkan ke dashboard..."
    );

    router.replace("/dashboard");
    router.refresh();
  }

  if (gateState.status === "checking") {
    return (
      <div className="flex items-center justify-center py-8">
        <div className="flex items-center gap-3 text-sm font-medium text-[#18324B]/80">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
          Memeriksa status akun Company...
        </div>
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="space-y-4">
        <ConsoleAlert tone="error">{gateState.message}</ConsoleAlert>
        <Link href="/dashboard" className={consolePrimaryBtnClass}>
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  const isLocked = isSubmitting || Boolean(successMessage);

  return (
    <div className="space-y-6">
      <ConsoleAlert tone="info">
        <span className="text-xs leading-relaxed">
          Akun{" "}
          <span className="font-mono font-semibold">
            {gateState.user.username}
          </span>{" "}
          akan otomatis terdaftar sebagai{" "}
          <span className="font-semibold">Owner</span> perusahaan ini dengan
          status awal <span className="font-mono font-semibold">pending</span>.
          Perusahaan yang belum terverifikasi tetap dapat mencari kapasitas
          transportasi, namun belum dapat menawarkan kapasitas armada.
        </span>
      </ConsoleAlert>

      {errorMessage && <ConsoleAlert tone="error">{errorMessage}</ConsoleAlert>}

      {successMessage && (
        <ConsoleAlert tone="success">{successMessage}</ConsoleAlert>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <label
            htmlFor="company-name"
            className="block text-sm font-semibold text-[#18324B]"
          >
            Nama Perusahaan <span className="text-[#9A4B28]">*</span>
          </label>
          <input
            id="company-name"
            name="name"
            type="text"
            required
            disabled={isLocked}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="contoh: PT Nusantara Kargo Sejahtera"
            className={`mt-1.5 ${consoleInputClass}`}
          />
        </div>

        <div>
          <label
            htmlFor="company-industry"
            className="block text-sm font-semibold text-[#18324B]"
          >
            Kategori Industri <span className="text-[#9A4B28]">*</span>
          </label>
          <input
            id="company-industry"
            name="industry_category"
            type="text"
            required
            disabled={isLocked}
            value={industryCategory}
            onChange={(e) => setIndustryCategory(e.target.value)}
            placeholder="Pilih saran di bawah atau ketik manual"
            className={`mt-1.5 ${consoleInputClass}`}
          />

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {SUGGESTED_INDUSTRIES.map((category) => {
              const isSelected =
                industryCategory.trim().toLowerCase() === category.toLowerCase();
              return (
                <button
                  key={category}
                  type="button"
                  disabled={isLocked}
                  onClick={() => setIndustryCategory(category)}
                  className={`cursor-pointer rounded-[4px] border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    isSelected
                      ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                      : "border-[#18324B]/20 bg-[#F4F1E8] text-[#18324B]/80 hover:bg-[#ECE7DA]"
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="company-email"
              className="block text-sm font-semibold text-[#18324B]"
            >
              Email Perusahaan
            </label>
            <input
              id="company-email"
              name="contact_email"
              type="email"
              disabled={isLocked}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="ops@perusahaan.co.id"
              className={`mt-1.5 ${consoleInputClass}`}
            />
          </div>

          <div>
            <label
              htmlFor="company-phone"
              className="block text-sm font-semibold text-[#18324B]"
            >
              Nomor Telepon
            </label>
            <input
              id="company-phone"
              name="contact_phone"
              type="tel"
              disabled={isLocked}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+62 21 5550199"
              className={`mt-1.5 ${consoleInputClass}`}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="company-address"
            className="block text-sm font-semibold text-[#18324B]"
          >
            Alamat Perusahaan <span className="text-[#9A4B28]">*</span>
          </label>
          <textarea
            id="company-address"
            name="address"
            rows={3}
            required
            disabled={isLocked}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Jl. Raya Logistik No. 10, Jakarta Utara"
            className={`mt-1.5 ${consoleInputClass}`}
          />
        </div>

        <div>
          <label
            htmlFor="company-description"
            className="block text-sm font-semibold text-[#18324B]"
          >
            Deskripsi Perusahaan
          </label>
          <textarea
            id="company-description"
            name="description"
            rows={3}
            disabled={isLocked}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Profil singkat operasional atau layanan perusahaan Anda (opsional)"
            className={`mt-1.5 ${consoleInputClass}`}
          />
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#18324B]/12 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/dashboard" className={consoleSecondaryBtnClass}>
            Kembali ke Dashboard
          </Link>

          <button
            type="submit"
            disabled={isLocked}
            className={consolePrimaryBtnClass}
          >
            {isSubmitting && (
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#F4F1E8] border-t-transparent" />
            )}
            <span>
              {isSubmitting ? "Menyimpan Profil..." : "Simpan Profil Perusahaan"}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
