import type { Metadata } from "next";
import { AdminCompaniesContent } from "@/components/AdminCompaniesContent";

export const metadata: Metadata = {
  title: "Verifikasi Perusahaan (Super Admin) — Nexus Load",
  description: "Konsol Super Admin untuk memverifikasi profil dan dokumen perusahaan Nexus Load.",
};

export default function AdminCompaniesPage() {
  return <AdminCompaniesContent />;
}
