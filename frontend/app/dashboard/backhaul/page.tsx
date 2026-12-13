import { Suspense } from "react";
import type { Metadata } from "next";
import { BackhaulOpportunitiesContent } from "@/components/BackhaulOpportunitiesContent";

export const metadata: Metadata = {
  title: "Peluang Muatan Balik — Nexus Load",
  description:
    "Temukan muatan pengisi untuk rute kembali armada Anda beserta penilaian kecocokan dan pemeriksaan kondisi operasional.",
};

export default function BackhaulOpportunitiesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center py-12">
          <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            Memuat peluang muatan balik...
          </div>
        </div>
      }
    >
      <BackhaulOpportunitiesContent />
    </Suspense>
  );
}
