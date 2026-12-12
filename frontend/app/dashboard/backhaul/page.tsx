import { Suspense } from "react";
import type { Metadata } from "next";
import { BackhaulOpportunitiesContent } from "@/components/BackhaulOpportunitiesContent";

export const metadata: Metadata = {
  title: "Peluang Backhaul AI — Nexus Load",
  description:
    "Pindai, tinjau skor kesesuaian AI, dan evaluasi peringatan risiko operasional untuk peluang muatan kembali armada Anda.",
};

export default function BackhaulOpportunitiesPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
          <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <div className="h-6 w-56 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="mt-4 h-4 w-80 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          </div>
        </main>
      }
    >
      <BackhaulOpportunitiesContent />
    </Suspense>
  );
}
