import { Suspense } from "react";
import type { Metadata } from "next";
import { ShipmentsContent } from "@/components/ShipmentsContent";
import { TablePageSkeleton } from "@/components/Skeletons";

export const metadata: Metadata = {
  title: "Permintaan Pengiriman — Nexus Load",
  description: "Manajemen permintaan pengiriman muatan perusahaan pada Nexus Load.",
};

export default function ShipmentsPage() {
  return (
    <Suspense
      fallback={
        <TablePageSkeleton
          metricCount={5}
          rows={5}
          columns={6}
          label="Memuat permintaan pengiriman..."
        />
      }
    >
      <ShipmentsContent />
    </Suspense>
  );
}
