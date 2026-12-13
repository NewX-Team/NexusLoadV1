import type { Metadata } from "next";
import { DriverHistoryContent } from "@/components/DriverHistoryContent";

export const metadata: Metadata = {
  title: "Riwayat & Laporan Perjalanan — Nexus Load",
  description:
    "Riwayat laporan keberangkatan, perkembangan perjalanan, kendala, kedatangan, dan perjalanan selesai.",
};

export default function DriverHistoryPage() {
  return <DriverHistoryContent />;
}
