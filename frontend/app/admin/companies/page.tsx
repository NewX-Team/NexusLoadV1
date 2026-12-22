import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminCompaniesContent } from "@/components/AdminCompaniesContent";
import { TablePageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Perusahaan & Verifikasi (Super Admin) — Nexus Load",
  description:
    "Konsol Super Admin untuk meninjau daftar perusahaan, memeriksa dokumen legalitas, dan mengelola keputusan verifikasi.",
};

export default function AdminCompaniesPage() {
  return (
    <Suspense
      fallback={
        <TablePageSkeleton
          metricCount={4}
          rows={5}
          columns={5}
          label="Memuat daftar perusahaan..."
        />
      }
    >
      <AdminCompaniesContent />
    </Suspense>
  );
}
