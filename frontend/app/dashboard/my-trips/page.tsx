import type { Metadata } from "next";
import { MyTripsContent } from "@/components/MyTripsContent";

export const metadata: Metadata = {
  title: "Perjalanan Saya — Nexus Load",
  description: "Daftar perjalanan yang ditugaskan kepada pengemudi dan pelaporan perjalanan.",
};

export default function MyTripsPage() {
  return <MyTripsContent />;
}
