import type { Metadata } from "next";
import { FleetContent } from "@/components/FleetContent";

export const metadata: Metadata = {
  title: "Fleet Management — Nexus Load",
  description: "Manajemen armada kendaraan perusahaan pada Nexus Load.",
};

export default function FleetPage() {
  return <FleetContent />;
}
