import type { Metadata } from "next";
import Link from "next/link";
import { CompanyOnboardingForm } from "@/components/CompanyOnboardingForm";

export const metadata: Metadata = {
  title: "Onboarding Perusahaan — Nexus Load",
  description: "Lengkapi profil perusahaan untuk mulai menggunakan Nexus Load.",
};

export default function CompanyOnboardingPage() {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
              NL
            </span>
            <span>Nexus Load</span>
          </Link>

          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Company Onboarding
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-10">
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Lengkapi Profil Perusahaan
            </h1>
            <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              Isi identitas perusahaan Anda untuk mengaktifkan keanggotaan{" "}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                Owner
              </span>{" "}
              pada jaringan kapasitas Nexus Load.
            </p>
          </div>

          <CompanyOnboardingForm />
        </div>
      </main>
    </div>
  );
}
