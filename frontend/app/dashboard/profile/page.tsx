import { Suspense } from "react";
import type { Metadata } from "next";
import { CompanyProfileCenterContent } from "@/components/CompanyProfileCenterContent";

export const metadata: Metadata = {
  title: "Pusat Profil & Pengaturan Akun — Nexus Load",
  description:
    "Kelola profil perusahaan, pengaturan akun masuk & kata sandi, serta dokumen legalitas perusahaan Nexus Load.",
};

export default function CompanyProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center py-12">
          <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            Memuat pusat profil perusahaan...
          </div>
        </div>
      }
    >
      <CompanyProfileCenterContent />
    </Suspense>
  );
}
