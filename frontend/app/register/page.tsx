import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { RegisterForm } from "@/components/RegisterForm";

export const metadata: Metadata = {
  title: "Daftar Perusahaan — Nexus Load",
  description: "Registrasi akun perusahaan pada platform Nexus Load.",
};

export default function RegisterPage() {
  return (
    <AuthShell
      title="Daftar Akun Perusahaan"
      subtitle="Buat akun Company untuk mulai terhubung dengan jaringan kapasitas logistik Nexus Load."
    >
      <RegisterForm />
    </AuthShell>
  );
}
