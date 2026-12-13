import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Masuk — Nexus Load",
  description: "Masuk ke platform Nexus Load.",
};

function LoginFormFallback() {
  return (
    <div className="space-y-4 py-2" aria-hidden="true">
      <div className="space-y-1.5">
        <div className="h-4 w-32 animate-pulse rounded bg-[#18324B]/12" />
        <div className="h-11 w-full animate-pulse rounded-lg bg-[#18324B]/8" />
      </div>
      <div className="space-y-1.5">
        <div className="h-4 w-24 animate-pulse rounded bg-[#18324B]/12" />
        <div className="h-11 w-full animate-pulse rounded-lg bg-[#18324B]/8" />
      </div>
      <div className="h-11 w-full animate-pulse rounded-lg bg-[#18324B]/18" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginFormFallback />}>
      <LoginForm />
    </Suspense>
  );
}
