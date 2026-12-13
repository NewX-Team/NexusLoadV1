import { Suspense } from "react";
import type { Metadata } from "next";
import { MyTripsContent } from "@/components/MyTripsContent";

export const metadata: Metadata = {
  title: "Perjalanan Saya (Pengemudi) — Nexus Load",
  description:
    "Daftar perjalanan yang ditugaskan kepada pengemudi, detail armada, dan pelaporan perjalanan manual.",
};

export default function MyTripsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center py-12">
          <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            Memuat daftar perjalanan pengemudi...
          </div>
        </div>
      }
    >
      <MyTripsContent />
    </Suspense>
  );
}
