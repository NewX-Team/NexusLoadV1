import { Suspense } from "react";
import type { Metadata } from "next";
import { BookingsContent } from "@/components/BookingsContent";

export const metadata: Metadata = {
  title: "Booking System — Nexus Load",
  description:
    "Cari trip penyedia armada yang sesuai dan kelola booking pengiriman pada Nexus Load.",
};

export default function BookingsPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl px-6 py-12">
          <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <div className="h-6 w-52 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="mt-4 h-4 w-72 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/70" />
          </div>
        </main>
      }
    >
      <BookingsContent />
    </Suspense>
  );
}
