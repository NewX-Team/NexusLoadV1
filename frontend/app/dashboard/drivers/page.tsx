import type { Metadata } from "next";
import { DriversContent } from "@/components/DriversContent";

export const metadata: Metadata = {
  title: "Driver Management — Nexus Load",
  description: "Manajemen akun dan profil pengemudi perusahaan pada Nexus Load.",
};

export default function DriversPage() {
  return <DriversContent />;
}
