"use client";

import Link from "next/link";
import { IdCard, ShieldCheck, User } from "lucide-react";
import { formatLicenseTypeLabel } from "@/lib/api/drivers";
import { formatDriverShortDate } from "@/lib/driver/humanize";
import { DriverWorkspaceShell } from "@/components/DriverWorkspaceShell";
import { useWorkspaceSession } from "@/components/WorkspaceSessionContext";
import {
  ConsoleAlert,
  ConsolePageHeader,
  consolePanelClass,
  consolePrimaryBtnClass,
} from "@/components/ConsolePrimitives";

function DriverProfileInner() {
  const workspace = useWorkspaceSession();
  const session = workspace?.session ?? null;

  if (!session) return null;

  const { user, driver_profile } = session;

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        eyebrow="Akun & Identitas Lapangan"
        title="Profil Pengemudi"
        description="Informasi akun operasional dan kelengkapan Surat Izin Mengemudi (SIM) yang terdaftar di perusahaan pengelola."
        actions={
          <Link
            href="/dashboard/my-trips"
            className={`${consolePrimaryBtnClass} min-h-11 sm:min-h-10`}
          >
            Lihat Tugas Perjalanan
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className={`${consolePanelClass} p-5`}>
          <div className="flex items-center gap-2 border-b border-[#18324B]/12 pb-3">
            <User className="h-4 w-4 text-[#C8754D]" strokeWidth={1.8} />
            <h2 className="text-base font-bold text-[#18324B]">
              Akun &amp; Perusahaan Pengelola
            </h2>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                Perusahaan Penugasan
              </dt>
              <dd className="mt-1 font-bold text-[#18324B]">
                {driver_profile?.company_name || "-"}
              </dd>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Username
                </dt>
                <dd className="mt-1 font-mono text-xs font-semibold text-[#18324B]">
                  {user.username}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Email Akun
                </dt>
                <dd className="mt-1 break-all font-mono text-xs font-semibold text-[#18324B]">
                  {user.email}
                </dd>
              </div>
            </div>
          </dl>
        </section>

        <section className={`${consolePanelClass} p-5`}>
          <div className="flex items-center gap-2 border-b border-[#18324B]/12 pb-3">
            <IdCard className="h-4 w-4 text-[#C8754D]" strokeWidth={1.8} />
            <h2 className="text-base font-bold text-[#18324B]">
              Data Pengemudi &amp; SIM
            </h2>
          </div>

          {!driver_profile ? (
            <ConsoleAlert tone="warning" className="mt-4">
              Profil pengemudi belum tersedia di akun ini. Hubungi administrator perusahaan Anda.
            </ConsoleAlert>
          ) : (
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Nama Lengkap
                </dt>
                <dd className="mt-1 font-semibold text-[#18324B]">
                  {driver_profile.full_name}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Nomor Telepon
                </dt>
                <dd className="mt-1 font-mono text-xs font-semibold text-[#18324B]">
                  {driver_profile.phone_number}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Nomor SIM
                </dt>
                <dd className="mt-1 font-mono text-xs font-bold text-[#18324B]">
                  {driver_profile.license_number || "-"}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Masa Berlaku SIM
                </dt>
                <dd className="mt-1 font-mono text-xs font-semibold text-[#18324B]">
                  {formatDriverShortDate(driver_profile.license_expires_at)}
                </dd>
              </div>
              <div className="rounded-[4px] border border-[#18324B]/12 bg-[#F4F1E8] p-3 sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                  Golongan / Jenis SIM
                </dt>
                <dd className="mt-1 text-xs font-semibold text-[#18324B]">
                  {formatLicenseTypeLabel(driver_profile.license_type)}
                </dd>
              </div>
            </dl>
          )}
        </section>
      </div>

      <ConsoleAlert tone="info" title="Pengelolaan Data & Hak Akses Pengemudi">
        <div className="flex items-start gap-2">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[#18324B]"
            strokeWidth={1.8}
          />
          <div className="space-y-1.5">
            <p>
              Akun pengemudi dibuat dan dikelola langsung oleh perusahaan Anda. Pengubahan data SIM, penonaktifan akun, maupun penugasan kendaraan hanya dapat dilakukan oleh pengelola perusahaan.
            </p>
            <p>
              Untuk kebutuhan koordinasi operasional, nama lengkap, email akun, dan nomor telepon Anda hanya dibagikan secara terbatas kepada perusahaan pemesan muatan setelah booking pada perjalanan yang Anda tangani disetujui oleh perusahaan penyedia, dan tetap terlihat pada riwayat booking terkait setelah perjalanan selesai. Nomor SIM, password, dan kredensial login Anda tidak dibagikan kepada pihak pemesan.
            </p>
          </div>
        </div>
      </ConsoleAlert>
    </div>
  );
}

export function DriverProfileContent() {
  return (
    <DriverWorkspaceShell>
      <DriverProfileInner />
    </DriverWorkspaceShell>
  );
}
