import type { Metadata } from "next";
import { TripsContent } from "@/components/TripsContent";

export const metadata: Metadata = {
  title: "Trip Management — Nexus Load",
  description: "Manajemen perjalanan armada dan laporan driver pada Nexus Load.",
};

export default function TripsPage() {
  return <TripsContent />;
}
