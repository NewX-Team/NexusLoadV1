import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminCompanyDetailContent } from "@/components/AdminCompanyDetailContent";
import { DetailPageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Detail & Verifikasi Perusahaan (Super Admin) — Nexus Load",
  description:
    "Pemeriksaan profil perusahaan, dokumen legalitas, armada kendaraan, serta penetapan keputusan verifikasi perusahaan.",
};

export default function AdminCompanyDetailPage() {
  return (
    <Suspense
      fallback={<DetailPageSkeleton label="Memuat detail perusahaan..." />}
    >
      <AdminCompanyDetailContent />
    </Suspense>
  );
}
