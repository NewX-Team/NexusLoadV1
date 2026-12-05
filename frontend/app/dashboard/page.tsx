import type { Metadata } from "next";
import { DashboardContent } from "@/components/DashboardContent";

export const metadata: Metadata = {
  title: "Dashboard — Nexus Load",
  description: "Dashboard sementara pengguna terautentikasi Nexus Load.",
};

export default function DashboardPage() {
  return <DashboardContent />;
}
