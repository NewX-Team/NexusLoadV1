import type { Metadata } from "next";
import Link from "next/link";
import { CompanyOnboardingForm } from "@/components/CompanyOnboardingForm";

export const metadata: Metadata = {
  title: "Onboarding Perusahaan — Nexus Load",
  description: "Lengkapi profil perusahaan untuk mulai menggunakan Nexus Load.",
};

export default function CompanyOnboardingPage() {
  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B]">
      <header className="border-b border-[#102336] bg-[#18324B] text-[#F4F1E8]">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-6 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-sm font-bold tracking-tight text-[#F4F1E8]"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] border border-[#F4F1E8]/25 bg-[#102336] font-mono text-xs font-bold text-[#F4F1E8]">
              NL
            </span>
            <span>Nexus Load</span>
          </Link>

          <span className="border-l border-[#F4F1E8]/25 pl-3 font-mono text-xs uppercase tracking-wider text-[#F4F1E8]/78">
            Company Onboarding
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8 sm:px-8 sm:py-10">
        <div className="rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] p-6 sm:p-8">
          <div className="mb-6 border-b border-[#18324B]/14 pb-5">
            <div
              className="mb-2.5 h-0.5 w-10 bg-[#C8754D]"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold tracking-tight text-[#18324B] sm:text-2xl">
              Lengkapi Profil Perusahaan
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#18324B]/74">
              Isi identitas perusahaan Anda untuk mengaktifkan keanggotaan{" "}
              <span className="font-semibold text-[#18324B]">Owner</span> pada
              jaringan kapasitas Nexus Load.
            </p>
          </div>

          <CompanyOnboardingForm />
        </div>
      </main>
    </div>
  );
}
