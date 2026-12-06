import type { Metadata } from "next";
import { ShipmentsContent } from "@/components/ShipmentsContent";

export const metadata: Metadata = {
  title: "Permintaan Pengiriman — Nexus Load",
  description: "Manajemen permintaan pengiriman muatan perusahaan pada Nexus Load.",
};

export default function ShipmentsPage() {
  return <ShipmentsContent />;
}
