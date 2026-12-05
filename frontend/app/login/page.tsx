import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Masuk — Nexus Load",
  description: "Masuk ke platform Nexus Load.",
};

function LoginFormFallback() {
  return (
    <div className="space-y-4 py-4">
      <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-zinc-200 dark:bg-zinc-700" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      title="Masuk ke Nexus Load"
      subtitle="Gunakan username atau email dan password akun Anda untuk melanjutkan."
    >
      <Suspense fallback={<LoginFormFallback />}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
