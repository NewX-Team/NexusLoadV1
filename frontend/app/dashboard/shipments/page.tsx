import { Suspense } from "react";
import type { Metadata } from "next";
import { ShipmentsContent } from "@/components/ShipmentsContent";

export const metadata: Metadata = {
  title: "Permintaan Pengiriman — Nexus Load",
  description: "Manajemen permintaan pengiriman muatan perusahaan pada Nexus Load.",
};

export default function ShipmentsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center py-12">
          <div className="flex items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-5 py-3.5 text-sm font-medium text-[#18324B]">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
            Memuat permintaan pengiriman...
          </div>
        </div>
      }
    >
      <ShipmentsContent />
    </Suspense>
  );
}
