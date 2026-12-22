import { Suspense } from "react";
import type { Metadata } from "next";
import { MyTripsContent } from "@/components/MyTripsContent";
import { CardListSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Perjalanan Saya (Pengemudi) — Nexus Load",
  description:
    "Daftar perjalanan yang ditugaskan kepada pengemudi, detail armada, dan pelaporan perjalanan manual.",
};

export default function MyTripsPage() {
  return (
    <Suspense
      fallback={
        <CardListSkeleton
          count={3}
          label="Memuat daftar perjalanan pengemudi..."
        />
      }
    >
      <MyTripsContent />
    </Suspense>
  );
}
