import { Suspense } from "react";
import type { Metadata } from "next";
import { CompanyProfileCenterContent } from "@/components/CompanyProfileCenterContent";
import { DetailPageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Pusat Profil & Pengaturan Akun — Nexus Load",
  description:
    "Kelola profil perusahaan, pengaturan akun masuk & kata sandi, serta dokumen legalitas perusahaan Nexus Load.",
};

export default function CompanyProfilePage() {
  return (
    <Suspense
      fallback={<DetailPageSkeleton label="Memuat pusat profil perusahaan..." />}
    >
      <CompanyProfileCenterContent />
    </Suspense>
  );
}
