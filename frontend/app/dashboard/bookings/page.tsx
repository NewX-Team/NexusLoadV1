import { Suspense } from "react";
import type { Metadata } from "next";
import { BookingsContent } from "@/components/BookingsContent";
import { BookingsPageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Booking System — Nexus Load",
  description:
    "Cari trip penyedia armada yang sesuai dan kelola booking pengiriman pada Nexus Load.",
};

export default function BookingsPage() {
  return (
    <Suspense
      fallback={<BookingsPageSkeleton label="Memuat sistem booking..." />}
    >
      <BookingsContent />
    </Suspense>
  );
}
