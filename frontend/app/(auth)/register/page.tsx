import type { Metadata } from "next";
import { RegisterForm } from "@/components/RegisterForm";

export const metadata: Metadata = {
  title: "Daftar Perusahaan — Nexus Load",
  description: "Registrasi akun perusahaan pada platform Nexus Load.",
};

export default function RegisterPage() {
  return <RegisterForm />;
}
