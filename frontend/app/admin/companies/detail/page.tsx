import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminCompanyDetailContent } from "@/components/AdminCompanyDetailContent";

export const metadata: Metadata = {
  title: "Detail & Verifikasi Perusahaan (Super Admin) — Nexus Load",
  description:
    "Pemeriksaan profil perusahaan, dokumen legalitas, armada kendaraan, serta penetapan keputusan verifikasi perusahaan.",
};

export default function AdminCompanyDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center py-12">
          <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            Memuat detail perusahaan...
          </div>
        </div>
      }
    >
      <AdminCompanyDetailContent />
    </Suspense>
  );
}
