import { Suspense } from "react";
import type { Metadata } from "next";
import { BackhaulOpportunitiesContent } from "@/components/BackhaulOpportunitiesContent";
import { BackhaulPageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Peluang Muatan Balik — Nexus Load",
  description:
    "Temukan muatan pengisi untuk rute kembali armada Anda beserta penilaian kecocokan dan pemeriksaan kondisi operasional.",
};

export default function BackhaulOpportunitiesPage() {
  return (
    <Suspense
      fallback={<BackhaulPageSkeleton label="Memuat peluang muatan balik..." />}
    >
      <BackhaulOpportunitiesContent />
    </Suspense>
  );
}
