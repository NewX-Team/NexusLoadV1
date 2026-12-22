import { Suspense } from "react";
import type { Metadata } from "next";
import { AdminInspectionsContent } from "@/components/AdminInspectionsContent";
import { TablePageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Inspeksi Kendaraan (Super Admin) — Nexus Load",
  description:
    "Pusat manajemen inspeksi teknis kendaraan dan pencatatan riwayat inspeksi resmi platform Nexus Load.",
};

export default function AdminInspectionsPage() {
  return (
    <Suspense
      fallback={
        <TablePageSkeleton
          metricCount={4}
          rows={5}
          columns={5}
          label="Memuat pusat inspeksi kendaraan..."
        />
      }
    >
      <AdminInspectionsContent />
    </Suspense>
  );
}
