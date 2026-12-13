import type { Metadata } from "next";
import { DriverProfileContent } from "@/components/DriverProfileContent";

export const metadata: Metadata = {
  title: "Akun & Data SIM Pengemudi — Nexus Load",
  description:
    "Informasi akun pengemudi, perusahaan pengelola, nomor telepon, dan data SIM resmi.",
};

export default function DriverProfilePage() {
  return <DriverProfileContent />;
}
