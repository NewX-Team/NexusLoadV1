"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, type AuthUser } from "@/lib/api/auth";
import { createCompanyProfile } from "@/lib/api/company";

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
        <div className="flex items-center gap-3 text-sm font-medium text-zinc-600 dark:text-zinc-300">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
          Memeriksa status akun Company...
        </div>
      </div>
    );
  }

  if (gateState.status === "forbidden" || gateState.status === "error") {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {gateState.message}
        </div>
        <Link
          href="/dashboard"
          className="inline-flex rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 px-4 py-3 text-xs leading-5 text-blue-900 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-200">
        Akun{" "}
        <span className="font-mono font-semibold">{gateState.user.username}</span>{" "}
        akan otomatis terdaftar sebagai{" "}
        <span className="font-semibold">Owner</span> perusahaan ini dengan status
        awal <span className="font-mono font-semibold">pending</span>. Perusahaan
        yang belum terverifikasi tetap dapat mencari kapasitas transportasi,
        namun belum dapat menawarkan kapasitas armada.
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          {successMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <label
            htmlFor="company-name"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Nama Perusahaan <span className="text-rose-600">*</span>
          </label>
          <input
            id="company-name"
            name="name"
            type="text"
            required
            disabled={isSubmitting || Boolean(successMessage)}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="contoh: PT Nusantara Kargo Sejahtera"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div>
          <label
            htmlFor="company-industry"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Kategori Industri <span className="text-rose-600">*</span>
          </label>
          <input
            id="company-industry"
            name="industry_category"
            type="text"
            required
            disabled={isSubmitting || Boolean(successMessage)}
            value={industryCategory}
            onChange={(e) => setIndustryCategory(e.target.value)}
            placeholder="Pilih saran di bawah atau ketik manual"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />

          <div className="mt-2.5 flex flex-wrap gap-2">
            {SUGGESTED_INDUSTRIES.map((category) => {
              const isSelected =
                industryCategory.trim().toLowerCase() === category.toLowerCase();
              return (
                <button
                  key={category}
                  type="button"
                  disabled={isSubmitting || Boolean(successMessage)}
                  onClick={() => setIndustryCategory(category)}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isSelected
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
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
              className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
            >
              Email Perusahaan
            </label>
            <input
              id="company-email"
              name="contact_email"
              type="email"
              disabled={isSubmitting || Boolean(successMessage)}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="ops@perusahaan.co.id"
              className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div>
            <label
              htmlFor="company-phone"
              className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
            >
              Nomor Telepon
            </label>
            <input
              id="company-phone"
              name="contact_phone"
              type="tel"
              disabled={isSubmitting || Boolean(successMessage)}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+62 21 5550199"
              className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="company-address"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Alamat Perusahaan <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="company-address"
            name="address"
            rows={3}
            required
            disabled={isSubmitting || Boolean(successMessage)}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Jl. Raya Logistik No. 10, Jakarta Utara"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div>
          <label
            htmlFor="company-description"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Deskripsi Perusahaan
          </label>
          <textarea
            id="company-description"
            name="description"
            rows={3}
            disabled={isSubmitting || Boolean(successMessage)}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Profil singkat operasional atau layanan perusahaan Anda (opsional)"
            className="mt-1.5 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Kembali ke Dashboard
          </Link>

          <button
            type="submit"
            disabled={isSubmitting || Boolean(successMessage)}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting && (
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            )}
            {isSubmitting ? "Menyimpan Profil..." : "Simpan Profil Perusahaan"}
          </button>
        </div>
      </form>
    </div>
  );
}
