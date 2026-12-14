"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { fetchCurrentUser, type AccountType, type AuthMeData } from "@/lib/api/auth";

function resolveDashboardPath(profile: AuthMeData): string {
  const accountType: AccountType = profile.user.account_type;
  switch (accountType) {
    case "company":
      return profile.profile_status === "company_profile_incomplete"
        ? "/onboarding/company"
        : "/dashboard";
    case "driver":
      return "/dashboard";
    case "super_admin":
      return "/dashboard";
  }
}

function formatRoleLabel(accountType: AccountType): string {
  switch (accountType) {
    case "company":
      return "Perusahaan";
    case "driver":
      return "Pengemudi";
    case "super_admin":
      return "Super Admin";
  }
}

function NexusLoadBrandMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="6"
        fill="#18324B"
        stroke="#F4F1E8"
        strokeOpacity="0.3"
        strokeWidth="1.25"
      />
      <path
        d="M7 11.5H23.5"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M20 8L23.75 11.5L20 15"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M25 20.5H8.5"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 17L8.25 20.5L12 24"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const SOLUTION_POINTS = [
  {
    index: "01",
    title: "Mempertemukan kebutuhan dan kapasitas tersedia",
    body: "Permintaan pengiriman dari pemilik muatan dipasangkan terhadap sisa kapasitas berat dan volume perjalanan yang ditawarkan perusahaan.",
  },
  {
    index: "02",
    title: "Koordinasi pemesanan antarperusahaan",
    body: "Pengajuan, persetujuan, penolakan, dan pembatalan booking tercatat terstruktur antara perusahaan penyedia armada dan pemilik muatan.",
  },
  {
    index: "03",
    title: "Pemantauan perkembangan perjalanan",
    body: "Pengemudi mengirim laporan keberangkatan, titik pemeriksaan, kendala, hingga kedatangan beserta foto bukti lapangan.",
  },
  {
    index: "04",
    title: "Penilaian peluang muatan balik",
    body: "Sistem membantu menyaring kecocokan rute arah balik serta mengevaluasi jadwal, utilisasi ruang, dan status inspeksi armada.",
  },
] as const;

const CORE_MODULES = [
  {
    index: "01",
    name: "Fleet Management",
    subtitle: "Manajemen Armada",
    description:
      "Pengelolaan data kendaraan perusahaan, nomor polisi, jenis armada, batas kapasitas berat dan volume, status operasional, serta status inspeksi resmi.",
  },
  {
    index: "02",
    name: "Driver Management",
    subtitle: "Manajemen Pengemudi",
    description:
      "Pengelolaan akun dan profil pengemudi, kelengkapan nomor dan masa berlaku SIM, serta penugasan pengemudi perusahaan ke jadwal perjalanan.",
  },
  {
    index: "03",
    name: "Trip Management",
    subtitle: "Manajemen Perjalanan",
    description:
      "Penyusunan draf perjalanan, publikasi jadwal antarkota, penawaran kapasitas muatan sesuai batas kendaraan, serta pengelolaan status perjalanan.",
  },
  {
    index: "04",
    name: "Trip Reporting",
    subtitle: "Laporan Perjalanan Pengemudi",
    description:
      "Pencatatan manual oleh pengemudi di lapangan untuk status keberangkatan, checkpoint, laporan kendala, dan kedatangan dengan lampiran foto bukti.",
  },
  {
    index: "05",
    name: "Shipment Requests",
    subtitle: "Permintaan Muatan",
    description:
      "Pengajuan dan pengelolaan kebutuhan pengiriman lengkap dengan rute asal–tujuan, jadwal ambil, tenggat pengiriman, berat, volume, dan preferensi armada.",
  },
  {
    index: "06",
    name: "Booking",
    subtitle: "Pemesanan Perjalanan",
    description:
      "Pencarian jadwal perjalanan yang memenuhi syarat rute dan kapasitas serta proses pengajuan, persetujuan, penolakan, atau pembatalan booking.",
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: "Langkah 01",
    title: "Perusahaan mendaftarkan akun dan melengkapi profil",
    description:
      "Buat akun perusahaan, isi identitas operasional, lalu unggah dokumen legalitas untuk proses peninjauan dan verifikasi platform.",
  },
  {
    step: "Langkah 02",
    title: "Perusahaan mengelola armada dan perjalanan",
    description:
      "Catat data kendaraan serta pengemudi, kemudian publikasikan jadwal perjalanan dan kapasitas yang ditawarkan sesuai ketentuan verifikasi.",
  },
  {
    step: "Langkah 03",
    title: "Perusahaan lain membuat permintaan pengiriman",
    description:
      "Pemilik muatan mengajukan kebutuhan pengiriman berisi rute, jadwal pengambilan, batas waktu tiba, serta kebutuhan kapasitas.",
  },
  {
    step: "Langkah 04",
    title: "Menemukan dan mengevaluasi peluang muatan",
    description:
      "Nexus Load menyaring pasangan rute, jadwal, dan kapasitas yang layak lalu membantu menilai peluang muatan balik sebelum tindak lanjut booking.",
  },
] as const;

const AI_CRITERIA = [
  {
    code: "01",
    title: "Kesesuaian rute berlawanan",
    detail:
      "Memeriksa permintaan pengiriman yang mengarah dari tujuan perjalanan ke titik asal semula dari perusahaan terverifikasi yang berbeda.",
  },
  {
    code: "02",
    title: "Kapasitas berat dan volume",
    detail:
      "Mengukur kesesuaian bobot serta volume muatan terhadap sisa kapasitas yang ditawarkan dan masih tersedia pada perjalanan.",
  },
  {
    code: "03",
    title: "Jadwal dan jeda waktu",
    detail:
      "Memperhitungkan jeda persiapan setelah armada tiba, waktu penjemputan, perkiraan durasi kembali, dan kelonggaran tenggat tiba.",
  },
  {
    code: "04",
    title: "Skor kesesuaian peluang",
    detail:
      "Menghasilkan skor pemeringkatan komparatif sehingga operator dapat meninjau kandidat yang paling selaras secara operasional terlebih dahulu.",
  },
  {
    code: "05",
    title: "Peringatan operasional",
    detail:
      "Pada konfigurasi model yang mendukungnya, sistem menampilkan penanda risiko seperti tenggat sangat ketat, utilisasi mendekati penuh, atau kondisi inspeksi perlu perhatian.",
  },
] as const;

export function LandingPageContent() {
  const [activeSession, setActiveSession] = useState<AuthMeData | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetchCurrentUser(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        setActiveSession(result.data);
      }
    });

    return () => {
      controller.abort();
    };
  }, []);

  const dashboardHref = activeSession
    ? resolveDashboardPath(activeSession)
    : "/dashboard";
  const dashboardCtaLabel =
    activeSession?.user.account_type === "company" &&
    activeSession.profile_status === "company_profile_incomplete"
      ? "Lengkapi Profil Perusahaan"
      : "Buka Dashboard";

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[4px] focus:bg-[#18324B] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#F4F1E8] focus:outline-2 focus:outline-offset-2 focus:outline-[#C8754D]"
      >
        Langsung ke konten utama
      </a>

      {/* Top Public Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#18324B]/14 bg-[#F4F1E8]">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-3 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
          >
            <NexusLoadBrandMark />
            <div className="flex flex-col">
              <span className="text-[15px] font-bold tracking-tight text-[#18324B]">
                Nexus Load
              </span>
              <span className="hidden text-[10px] font-semibold uppercase tracking-[0.14em] text-[#18324B]/64 sm:block">
                Logistics Network
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Navigasi publik"
            className="hidden items-center gap-6 md:flex"
          >
            <div className="flex items-center gap-6 text-[13px] font-medium text-[#18324B]/82">
              <a
                href="#tentang-platform"
                className="rounded-[4px] py-1 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C8754D]"
              >
                Tentang Platform
              </a>
              <a
                href="#fitur"
                className="rounded-[4px] py-1 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C8754D]"
              >
                Fitur
              </a>
              <a
                href="#cara-kerja"
                className="rounded-[4px] py-1 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C8754D]"
              >
                Cara Kerja
              </a>
            </div>

            <span aria-hidden="true" className="h-4 w-px bg-[#18324B]/18" />

            {activeSession ? (
              <div className="flex items-center gap-3">
                <span className="hidden font-mono text-[11px] text-[#18324B]/70 lg:inline">
                  @{activeSession.user.username} ·{" "}
                  {formatRoleLabel(activeSession.user.account_type)}
                </span>
                <Link
                  href={dashboardHref}
                  className="inline-flex min-h-10 items-center justify-center rounded-[4px] bg-[#18324B] px-4 py-2 text-[13px] font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                >
                  {dashboardCtaLabel}
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <Link
                  href="/login"
                  className="inline-flex min-h-10 items-center justify-center rounded-[4px] border border-[#18324B]/24 bg-[#FBF9F4] px-4 py-2 text-[13px] font-semibold text-[#18324B] transition-colors hover:border-[#18324B] hover:bg-[#ECE7DA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                >
                  Masuk
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-10 items-center justify-center rounded-[4px] bg-[#C8754D] px-4 py-2 text-[13px] font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B2613A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18324B]"
                >
                  Daftar Perusahaan
                </Link>
              </div>
            )}
          </nav>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-public-nav"
            aria-label={
              isMobileMenuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"
            }
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[4px] border border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] transition-colors hover:border-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] md:hidden"
          >
            {isMobileMenuOpen ? (
              <X className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Mobile Drawer */}
        {isMobileMenuOpen && (
          <nav
            id="mobile-public-nav"
            aria-label="Navigasi publik mobile"
            className="border-t border-[#18324B]/14 bg-[#FBF9F4] px-5 py-4 md:hidden"
          >
            <div className="flex flex-col divide-y divide-[#18324B]/10">
              <a
                href="#tentang-platform"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex min-h-11 items-center text-sm font-medium text-[#18324B]"
              >
                Tentang Platform
              </a>
              <a
                href="#fitur"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex min-h-11 items-center text-sm font-medium text-[#18324B]"
              >
                Fitur
              </a>
              <a
                href="#cara-kerja"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex min-h-11 items-center text-sm font-medium text-[#18324B]"
              >
                Cara Kerja
              </a>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[#18324B]/14 pt-4">
              {activeSession ? (
                <>
                  <p className="font-mono text-xs text-[#18324B]/72">
                    Sesi aktif: @{activeSession.user.username} (
                    {formatRoleLabel(activeSession.user.account_type)})
                  </p>
                  <Link
                    href={dashboardHref}
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-[4px] bg-[#18324B] px-4 py-2.5 text-sm font-semibold text-[#F4F1E8]"
                  >
                    {dashboardCtaLabel}
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/register"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-[4px] bg-[#C8754D] px-4 py-2.5 text-sm font-semibold text-[#FBF9F4]"
                  >
                    Daftar Perusahaan
                  </Link>
                  <Link
                    href="/login"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-[4px] border border-[#18324B]/24 bg-[#F4F1E8] px-4 py-2.5 text-sm font-semibold text-[#18324B]"
                  >
                    Masuk
                  </Link>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main-content" className="flex-1">
        {/* HERO SECTION */}
        <section className="border-b border-[#18324B]/14 bg-[#F4F1E8]">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-20">
            <div className="lg:col-span-6">
              <p className="inline-flex items-center border-l-2 border-[#C8754D] pl-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A4B28]">
                LOGISTICS NETWORK PLATFORM
              </p>

              <h1 className="mt-4 text-3xl font-bold leading-[1.12] tracking-[-0.025em] text-[#18324B] sm:text-4xl lg:text-[44px]">
                Setiap perjalanan punya peluang untuk membawa lebih banyak.
              </h1>

              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#18324B]/80 sm:text-base">
                Nexus Load menghubungkan kebutuhan pengiriman dengan kapasitas
                armada yang tersedia, membantu perusahaan mengelola perjalanan
                dan menemukan peluang muatan balik.
              </p>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {activeSession ? (
                  <>
                    <Link
                      href={dashboardHref}
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] bg-[#18324B] px-5 py-3 text-sm font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                    >
                      {dashboardCtaLabel}
                    </Link>
                    <a
                      href="#cara-kerja"
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] border border-[#18324B]/24 bg-[#FBF9F4] px-5 py-3 text-sm font-semibold text-[#18324B] transition-colors hover:border-[#18324B] hover:bg-[#ECE7DA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                    >
                      Pelajari Cara Kerja
                    </a>
                  </>
                ) : (
                  <>
                    <Link
                      href="/register"
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] bg-[#C8754D] px-5 py-3 text-sm font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B2613A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18324B]"
                    >
                      Daftar Perusahaan
                    </Link>
                    <Link
                      href="/login"
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] border border-[#18324B]/26 bg-[#FBF9F4] px-5 py-3 text-sm font-semibold text-[#18324B] transition-colors hover:border-[#18324B] hover:bg-[#ECE7DA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                    >
                      Masuk
                    </Link>
                    <a
                      href="#cara-kerja"
                      className="inline-flex min-h-11 items-center justify-center px-2 py-2 text-sm font-semibold text-[#18324B]/82 underline-offset-4 transition-colors hover:text-[#18324B] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                    >
                      Pelajari Cara Kerja →
                    </a>
                  </>
                )}
              </div>

              <dl className="mt-9 grid grid-cols-1 gap-4 border-t border-[#18324B]/14 pt-6 sm:grid-cols-3">
                <div>
                  <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#18324B]/60">
                    Ruang Kerja
                  </dt>
                  <dd className="mt-1 text-xs font-semibold text-[#18324B]">
                    Perusahaan, Pengemudi &amp; Admin
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#18324B]/60">
                    Alur Operasional
                  </dt>
                  <dd className="mt-1 text-xs font-semibold text-[#18324B]">
                    Armada, Rute &amp; Booking B2B
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#18324B]/60">
                    Muatan Balik
                  </dt>
                  <dd className="mt-1 text-xs font-semibold text-[#18324B]">
                    Penilaian Kesesuaian &amp; Risiko
                  </dd>
                </div>
              </dl>
            </div>

            <div className="lg:col-span-6">
              <figure className="overflow-hidden rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4]">
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#18324B]">
                  <Image
                    src="/images/nexus-login-truck.jpg"
                    alt="Truk boks logistik antar kota yang beroperasi di area distribusi Nexus Load"
                    fill
                    priority
                    sizes="(min-width: 1024px) 560px, 100vw"
                    className="object-cover object-center"
                  />
                </div>
                <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-[#18324B]/14 px-4 py-3 text-xs">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#18324B]/74">
                    Distribusi Antarkota
                  </span>
                  <span className="text-[#9A4B28]">
                    Pengelolaan Armada &amp; Peluang Muatan Balik
                  </span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* PROBLEM AND SOLUTION SECTION */}
        <section
          id="tentang-platform"
          className="scroll-mt-16 border-b border-[#18324B]/14 bg-[#FBF9F4] py-14 sm:py-20"
        >
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <p className="border-l-2 border-[#C8754D] pl-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A4B28]">
                MASALAH &amp; PENDEKATAN
              </p>
              <h2 className="mt-3 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#18324B] sm:text-3xl">
                Setelah pengiriman selesai, kapasitas rute pulang kerap belum
                dimanfaatkan.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#18324B]/80 sm:text-[15px]">
                Setelah muatan dikirimkan, perjalanan kendaraan belum tentu
                selesai secara ekonomis. Kapasitas yang tersisa pada perjalanan
                kembali dapat menjadi peluang yang belum dimanfaatkan.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[#18324B]/74 sm:text-[15px]">
                Nexus Load menyediakan satu platform agar perusahaan penyedia
                armada dan pemilik muatan dapat menyusun penawaran kapasitas,
                memeriksa kesesuaian jadwal, dan menindaklanjuti booking tanpa
                klaim efisiensi yang tidak terverifikasi.
              </p>
            </div>

            <div className="lg:col-span-7">
              <div className="divide-y divide-[#18324B]/14 border-t border-b border-[#18324B]/16">
                {SOLUTION_POINTS.map((item) => (
                  <div
                    key={item.index}
                    className="grid grid-cols-1 gap-2 py-5 sm:grid-cols-12 sm:items-start sm:gap-4"
                  >
                    <span className="font-mono text-xs font-bold tracking-wider text-[#9A4B28] sm:col-span-2 sm:pt-0.5">
                      {item.index}
                    </span>
                    <div className="sm:col-span-10">
                      <h3 className="text-base font-semibold text-[#18324B]">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#18324B]/76">
                        {item.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* FEATURE OVERVIEW */}
        <section
          id="fitur"
          className="scroll-mt-16 border-b border-[#18324B]/14 bg-[#F4F1E8] py-14 sm:py-20"
        >
          <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col gap-4 border-b border-[#18324B]/14 pb-8 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="border-l-2 border-[#C8754D] pl-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A4B28]">
                  FITUR TERSEDIA
                </p>
                <h2 className="mt-3 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#18324B] sm:text-3xl">
                  Seluruh modul operasional yang berjalan di Nexus Load.
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-[#18324B]/76">
                Tujuh kemampuan inti yang terhubung langsung dengan ruang kerja
                Perusahaan, Pengemudi, dan pengawasan platform.
              </p>
            </div>

            {/* Editorial Ledger Matrix for Modules 01 - 06 */}
            <div className="mt-8 grid grid-cols-1 border-t border-l border-[#18324B]/16 bg-[#FBF9F4] md:grid-cols-2 lg:grid-cols-3">
              {CORE_MODULES.map((mod) => (
                <article
                  key={mod.index}
                  className="flex flex-col justify-between border-r border-b border-[#18324B]/16 p-6"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-mono text-xs font-bold tracking-wider text-[#9A4B28]">
                        {mod.index}
                      </span>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#18324B]/56">
                        {mod.subtitle}
                      </span>
                    </div>
                    <h3 className="mt-3 text-lg font-semibold tracking-tight text-[#18324B]">
                      {mod.name}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-[#18324B]/78">
                      {mod.description}
                    </p>
                  </div>
                </article>
              ))}
            </div>

            {/* Highlighted Architectural Panel for Module 07 */}
            <article className="mt-6 grid grid-cols-1 overflow-hidden rounded-[6px] border border-[#18324B]/18 bg-[#ECE7DA]/70 lg:grid-cols-12">
              <div className="p-6 sm:p-8 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs font-bold tracking-wider text-[#9A4B28]">
                    07
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#18324B]/68">
                    Analisis Muatan Balik
                  </span>
                </div>
                <h3 className="mt-2.5 text-xl font-bold tracking-tight text-[#18324B]">
                  AI Backhaul Opportunities
                </h3>
                <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#18324B]/82">
                  Memindai permintaan muatan terbuka di arah balik yang memenuhi
                  kelayakan rute, kapasitas kendaraan, dan jendela waktu
                  pengiriman, lalu menyajikan skor kesesuaian beserta catatan
                  risiko operasional untuk ditindaklanjuti perusahaan.
                </p>
              </div>

              <div className="flex flex-col justify-center border-t border-[#18324B]/14 bg-[#FBF9F4] p-6 sm:p-8 lg:col-span-5 lg:border-t-0 lg:border-l">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#18324B]/64">
                  Prinsip Operasional
                </p>
                <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#18324B]/82">
                  <li className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[#C8754D]"
                    />
                    <span>
                      Filter kelayakan teknis memeriksa verifikasi perusahaan,
                      status armada, rute balik, kapasitas, dan jadwal pickup.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[#C8754D]"
                    />
                    <span>
                      Operator tetap memutuskan tindak lanjut status: Disarankan,
                      Sudah Dilihat, Tertarik, atau Diabaikan.
                    </span>
                  </li>
                </ul>
              </div>
            </article>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section
          id="cara-kerja"
          className="scroll-mt-16 border-b border-[#18324B]/14 bg-[#FBF9F4] py-14 sm:py-20"
        >
          <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="border-l-2 border-[#C8754D] pl-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A4B28]">
                CARA KERJA
              </p>
              <h2 className="mt-3 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#18324B] sm:text-3xl">
                Empat langkah alur kerja di Nexus Load.
              </h2>
            </div>

            <ol className="mt-8 grid grid-cols-1 divide-y divide-[#18324B]/14 rounded-[6px] border border-[#18324B]/18 bg-[#F4F1E8]/55 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              {WORKFLOW_STEPS.map((item) => (
                <li key={item.step} className="flex flex-col p-6">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#9A4B28]">
                    {item.step}
                  </span>
                  <h3 className="mt-3 text-base font-semibold leading-snug text-[#18324B]">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#18324B]/76">
                    {item.description}
                  </p>
                </li>
              ))}
            </ol>

            <p className="mt-5 border-l-2 border-[#18324B]/24 pl-3 text-xs leading-relaxed text-[#18324B]/74">
              Penawaran kapasitas, publikasi perjalanan, dan pencocokan muatan
              antarperusahaan mengikuti ketentuan verifikasi profil perusahaan
              serta status kelayakan armada yang berlaku di platform.
            </p>
          </div>
        </section>

        {/* AI BACKHAUL EXPLANATION SECTION */}
        <section className="border-b border-[#102336] bg-[#18324B] py-14 text-[#F4F1E8] sm:py-20">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <p className="border-l-2 border-[#C8754D] pl-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[#E6A382]">
                EVALUASI PELUANG MUATAN BALIK
              </p>
              <h2 className="mt-3 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#F4F1E8] sm:text-3xl">
                Analisis yang membantu perusahaan menilai peluang muatan balik.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#F4F1E8]/82 sm:text-[15px]">
                Ketika perusahaan memindai perjalanan, sistem memeriksa aturan
                kelayakan terlebih dahulu sebelum memberi skor kesesuaian
                operasional pada tiap kandidat muatan balik.
              </p>

              <figure className="mt-7 overflow-hidden rounded-[6px] border border-[#F4F1E8]/18 bg-[#102336]">
                <div className="relative aspect-[16/10] w-full overflow-hidden">
                  <Image
                    src="/images/nexus-register-logistics.jpg"
                    alt="Terminal kontainer dan jalur pemuatan kargo antar moda transportasi"
                    fill
                    sizes="(min-width: 1024px) 460px, 100vw"
                    className="object-cover object-center"
                  />
                </div>
                <figcaption className="border-t border-[#F4F1E8]/14 px-4 py-2.5 font-mono text-[11px] text-[#F4F1E8]/72">
                  PENINJAUAN KAPASITAS &amp; JADWAL OPERASIONAL
                </figcaption>
              </figure>
            </div>

            <div className="lg:col-span-7">
              <div className="divide-y divide-[#F4F1E8]/14 border-t border-b border-[#F4F1E8]/18">
                {AI_CRITERIA.map((item) => (
                  <div
                    key={item.code}
                    className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-12 sm:items-start sm:gap-4"
                  >
                    <span className="font-mono text-xs font-bold tracking-wider text-[#C8754D] sm:col-span-2 sm:pt-0.5">
                      {item.code}
                    </span>
                    <div className="sm:col-span-10">
                      <h3 className="text-sm font-semibold text-[#F4F1E8] sm:text-base">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[#F4F1E8]/76 sm:text-sm">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 rounded-[4px] border border-[#C8754D]/45 bg-[#102336] p-4 sm:p-5">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#E6A382]">
                  Transparansi Skor Kesesuaian
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#F4F1E8]/82 sm:text-[13px]">
                  Skor kesesuaian peluang saat ini dikembangkan menggunakan
                  dataset sintetis untuk membantu prioritas peninjauan
                  kandidat. Skor bukan merupakan probabilitas keberhasilan
                  booking nyata, bukan prediksi keuntungan finansial, dan tidak
                  menggantikan verifikasi keputusan operasional perusahaan.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="border-b border-[#18324B]/14 bg-[#F4F1E8] py-14 sm:py-16">
          <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col justify-between gap-6 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] p-7 sm:p-10 lg:flex-row lg:items-center lg:gap-10">
              <div className="max-w-2xl">
                <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#9A4B28]">
                  AKSES PLATFORM PERUSAHAAN
                </p>
                <h2 className="mt-2.5 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#18324B] sm:text-3xl">
                  Mulai kelola peluang pengiriman perusahaan Anda.
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#18324B]/78">
                  Daftarkan akun perusahaan untuk mulai mendata armada,
                  menugaskan pengemudi, menerbitkan perjalanan, dan mengevaluasi
                  kebutuhan muatan balik.
                </p>
              </div>

              <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center">
                {activeSession ? (
                  <Link
                    href={dashboardHref}
                    className="inline-flex min-h-11 items-center justify-center rounded-[4px] bg-[#18324B] px-5 py-3 text-sm font-semibold text-[#F4F1E8] transition-colors hover:bg-[#102336] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                  >
                    {dashboardCtaLabel}
                  </Link>
                ) : (
                  <>
                    <Link
                      href="/register"
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] bg-[#C8754D] px-5 py-3 text-sm font-semibold text-[#FBF9F4] transition-colors hover:bg-[#B2613A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#18324B]"
                    >
                      Daftar Perusahaan
                    </Link>
                    <Link
                      href="/login"
                      className="inline-flex min-h-11 items-center justify-center rounded-[4px] border border-[#18324B]/24 bg-[#F4F1E8] px-5 py-3 text-sm font-semibold text-[#18324B] transition-colors hover:border-[#18324B] hover:bg-[#ECE7DA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
                    >
                      Masuk ke Nexus Load
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="bg-[#102336] text-[#F4F1E8]">
        <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <Link
                href="/"
                className="inline-flex items-center gap-3 rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
              >
                <NexusLoadBrandMark />
                <span className="text-base font-bold tracking-tight text-[#F4F1E8]">
                  Nexus Load
                </span>
              </Link>
              <p className="mt-3 max-w-sm text-xs leading-relaxed text-[#F4F1E8]/70">
                Platform jaringan logistik B2B untuk pengelolaan armada,
                perjalanan, permintaan pengiriman, koordinasi booking, dan
                evaluasi peluang muatan balik.
              </p>
            </div>

            <div className="lg:col-span-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F4F1E8]/55">
                Navigasi Halaman
              </p>
              <ul className="mt-3 space-y-2 text-xs text-[#F4F1E8]/80">
                <li>
                  <a
                    href="#tentang-platform"
                    className="inline-flex min-h-8 items-center transition-colors hover:text-[#F4F1E8]"
                  >
                    Tentang Platform
                  </a>
                </li>
                <li>
                  <a
                    href="#fitur"
                    className="inline-flex min-h-8 items-center transition-colors hover:text-[#F4F1E8]"
                  >
                    Fitur Operasional
                  </a>
                </li>
                <li>
                  <a
                    href="#cara-kerja"
                    className="inline-flex min-h-8 items-center transition-colors hover:text-[#F4F1E8]"
                  >
                    Cara Kerja
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F4F1E8]/55">
                Akses Akun
              </p>
              <ul className="mt-3 space-y-2 text-xs text-[#F4F1E8]/80">
                <li>
                  <Link
                    href="/login"
                    className="inline-flex min-h-8 items-center transition-colors hover:text-[#F4F1E8]"
                  >
                    Masuk
                  </Link>
                </li>
                <li>
                  <Link
                    href="/register"
                    className="inline-flex min-h-8 items-center transition-colors hover:text-[#F4F1E8]"
                  >
                    Daftar Perusahaan
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-[#F4F1E8]/14 pt-6 text-xs text-[#F4F1E8]/58">
            <p>&copy; 2026 Nexus Load. Hak cipta dilindungi.</p>
            <p className="font-mono text-[11px] text-[#F4F1E8]/52">
              Logistics Network Platform
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
