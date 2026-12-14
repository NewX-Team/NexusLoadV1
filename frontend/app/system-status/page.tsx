import type { Metadata } from "next";
import Link from "next/link";
import { IntegrationStatusPanel } from "@/components/IntegrationStatusPanel";

export const metadata: Metadata = {
  title: "Status Sistem — Nexus Load",
  description:
    "Halaman verifikasi integrasi teknis Frontend Next.js, Backend Express.js, dan AI Engine FastAPI pada Nexus Load.",
};

export default function SystemStatusPage() {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-6 py-12 sm:px-10">
        <header className="mb-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/"
                className="inline-flex items-center gap-2.5 rounded-full border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-xs transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <span className="inline-flex h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" />
                Nexus Load Platform
              </Link>
              <Link
                href="/"
                className="text-xs font-medium text-zinc-500 underline-offset-4 hover:text-zinc-800 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                Beranda
              </Link>
            </div>

            <nav className="flex flex-wrap items-center gap-2 text-sm">
              <Link
                href="/login"
                className="rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Masuk
              </Link>
              <Link
                href="/register"
                className="rounded-xl bg-blue-600 px-3.5 py-1.5 font-medium text-white transition hover:bg-blue-700"
              >
                Daftar Perusahaan
              </Link>
              <Link
                href="/dashboard"
                className="rounded-xl border border-zinc-200 bg-white px-3.5 py-1.5 font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Dashboard
              </Link>
            </nav>
          </div>

          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight text-zinc-950 sm:text-4xl dark:text-zinc-50">
              Nexus Load
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-zinc-600 sm:text-base dark:text-zinc-400">
              Verifikasi integrasi teknis antar layanan:{" "}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                Frontend (Next.js)
              </span>
              ,{" "}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                Backend (Express.js)
              </span>
              , dan{" "}
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                AI Engine (FastAPI)
              </span>
              .
            </p>
          </div>
        </header>

        <IntegrationStatusPanel />

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-5 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <p>
            Seluruh pemeriksaan dilakukan langsung ke endpoint backend{" "}
            <code className="font-mono text-zinc-700 dark:text-zinc-300">
              /api/health
            </code>{" "}
            dan{" "}
            <code className="font-mono text-zinc-700 dark:text-zinc-300">
              /api/ai/health
            </code>
            .
          </p>
          <Link
            href="/"
            className="font-medium text-zinc-700 underline-offset-4 hover:underline dark:text-zinc-300"
          >
            Kembali ke Beranda →
          </Link>
        </footer>
      </main>
    </div>
  );
}
