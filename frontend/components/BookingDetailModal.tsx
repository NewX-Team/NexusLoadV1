"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  FileImage,
  Mail,
  Phone,
  RefreshCw,
  Truck,
  X,
} from "lucide-react";
import {
  fetchCompanyBookingDetail,
  formatBookingDateTime,
  type BookingRecord,
  type BookingTripReportRecord,
} from "@/lib/api/bookings";
import { BookingStatusBadge } from "@/components/BookingStatusBadge";
import { ReportTypeBadge, TripStatusBadge } from "@/components/TripStatusBadge";
import { DriverAuthorizedPhotoModal } from "@/components/DriverAuthorizedPhotoModal";
import {
  ConsoleAlert,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface BookingDetailModalProps {
  bookingId: string;
  initialBooking?: BookingRecord | null;
  refreshNonce?: number;
  onClose: () => void;
}

function getDriverInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isContactEligibleStatus(status: BookingRecord["status"]): boolean {
  return (
    status === "confirmed" || status === "in_progress" || status === "completed"
  );
}

export function BookingDetailModal({
  bookingId,
  initialBooking,
  refreshNonce = 0,
  onClose,
}: BookingDetailModalProps) {
  return (
    <BookingDetailModalInner
      key={`${bookingId}-${refreshNonce}`}
      bookingId={bookingId}
      initialBooking={initialBooking}
      onClose={onClose}
    />
  );
}

function BookingDetailModalInner({
  bookingId,
  initialBooking,
  onClose,
}: Omit<BookingDetailModalProps, "refreshNonce">) {
  const [detailBooking, setDetailBooking] = useState<BookingRecord | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryToken, setRetryToken] = useState(0);
  const [activePhotoReport, setActivePhotoReport] =
    useState<BookingTripReportRecord | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCompanyBookingDetail(bookingId, controller.signal).then((res) => {
      if (!active || controller.signal.aborted) return;
      setIsLoading(false);
      if (!res.ok) {
        setErrorMessage(res.message);
        return;
      }
      setDetailBooking(res.data.booking);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [bookingId, retryToken]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !activePhotoReport) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activePhotoReport, onClose]);

  const headerBooking = detailBooking || initialBooking || null;
  const canShareContact = detailBooking
    ? isContactEligibleStatus(detailBooking.status)
    : false;
  const driverContact = canShareContact ? detailBooking?.driver_contact : null;
  const tripReports = canShareContact
    ? detailBooking?.trip_reports ?? []
    : [];
  const isJourneyCompleted =
    detailBooking?.status === "completed" ||
    detailBooking?.trip?.status === "completed";

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-detail-modal-title"
      >
        <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-5 sm:p-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {headerBooking && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/72">
                    <span>Booking:</span>
                    <BookingStatusBadge status={headerBooking.status} />
                  </span>
                )}
                {headerBooking?.trip && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#18324B]/72">
                    <span>Trip:</span>
                    <TripStatusBadge status={headerBooking.trip.status} />
                  </span>
                )}
                <span className="font-mono text-xs text-[#18324B]/60">
                  #{bookingId.slice(0, 8)}
                </span>
              </div>
              {headerBooking?.status === "pending" && (
                <p className="mt-1 text-xs font-medium text-[#8C3F19]">
                  Status Booking: Menunggu Persetujuan perusahaan penyedia
                  armada.
                </p>
              )}
              <h2
                id="booking-detail-modal-title"
                className="mt-1.5 break-words text-xl font-bold text-[#18324B]"
              >
                {headerBooking?.trip
                  ? `${headerBooking.trip.origin_location} → ${headerBooking.trip.destination_location}`
                  : "Detail Booking"}
              </h2>
              {isJourneyCompleted && (
                <p className="mt-1 text-xs font-medium text-[#18324B]/74">
                  Perjalanan telah selesai — informasi booking dan kontak
                  pengemudi tersimpan dalam riwayat.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
              aria-label="Tutup modal detail booking"
            >
              <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 space-y-5">
            {isLoading ? (
              <div className="flex items-center justify-center gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#F4F1E8] px-4 py-10 text-sm font-medium text-[#18324B]">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                <span>Memuat detail booking terverifikasi...</span>
              </div>
            ) : errorMessage ? (
              <div className="space-y-3">
                <ConsoleAlert tone="error" title="Gagal Memuat Detail Booking">
                  {errorMessage}
                </ConsoleAlert>
                <button
                  type="button"
                  onClick={() => {
                    setIsLoading(true);
                    setErrorMessage("");
                    setDetailBooking(null);
                    setRetryToken((t) => t + 1);
                  }}
                  className={consoleSecondaryBtnClass}
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Coba Lagi
                </button>
              </div>
            ) : detailBooking ? (
              <>
                {/* Shipment & Trip Summary */}
                <div className="grid gap-4 text-xs sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4 text-[#18324B]/82">
                    <p className="font-semibold uppercase tracking-[0.05em] text-[#18324B]">
                      Informasi Shipment
                    </p>
                    {detailBooking.shipment?.status && (
                      <p>
                        Status Shipment:{" "}
                        <span className="font-semibold text-[#18324B]">
                          {detailBooking.shipment.status === "open"
                            ? "Open — Menunggu Booking Disetujui"
                            : detailBooking.shipment.status}
                        </span>
                      </p>
                    )}
                    <p>Requester: {detailBooking.requester_company?.name}</p>
                    <p>Jenis Barang: {detailBooking.shipment?.cargo_type}</p>
                    <p className="font-mono">
                      Alokasi:{" "}
                      {detailBooking.allocated_weight_kg.toLocaleString("id-ID")}{" "}
                      kg · {detailBooking.allocated_volume_m3} m³
                    </p>
                    <p className="font-mono">
                      Pickup:{" "}
                      {formatBookingDateTime(
                        detailBooking.shipment?.pickup_scheduled_at
                      )}
                    </p>
                    <p className="font-mono">
                      Deadline:{" "}
                      {formatBookingDateTime(
                        detailBooking.shipment?.delivery_deadline_at
                      )}
                    </p>
                    {detailBooking.shipment?.notes && (
                      <p className="break-words">
                        Catatan: {detailBooking.shipment.notes}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4 text-[#18324B]/82">
                    <p className="font-semibold uppercase tracking-[0.05em] text-[#18324B]">
                      Informasi Trip &amp; Provider
                    </p>
                    <p>
                      Provider:{" "}
                      {detailBooking.trip?.provider_company_name ||
                        detailBooking.provider_company?.name}
                    </p>
                    <p className="font-mono">
                      Armada: {detailBooking.trip?.plate_number} (
                      {detailBooking.trip?.vehicle_type})
                    </p>
                    <p>Status Trip: {detailBooking.trip?.status}</p>
                    <p className="font-mono">
                      Rencana Berangkat:{" "}
                      {formatBookingDateTime(
                        detailBooking.trip?.planned_departure_at
                      )}
                    </p>
                    <p className="font-mono">
                      Rencana Tiba:{" "}
                      {formatBookingDateTime(
                        detailBooking.trip?.planned_arrival_at
                      )}
                    </p>
                    {detailBooking.agreed_at && (
                      <p className="font-mono">
                        Dikonfirmasi Pada:{" "}
                        {formatBookingDateTime(detailBooking.agreed_at)}
                      </p>
                    )}
                  </div>
                </div>

                {/* Driver Contact Card */}
                <section className="rounded-[6px] border border-[#18324B]/20 bg-[#F4F1E8]/75 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/12 pb-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9A4B28]">
                        Koordinasi Lapangan
                      </p>
                      <h3 className="text-sm font-bold text-[#18324B]">
                        Kontak Pengemudi
                      </h3>
                    </div>
                    {detailBooking.trip && (
                      <div className="flex items-center gap-2">
                        <TripStatusBadge status={detailBooking.trip.status} />
                        {isJourneyCompleted && (
                          <span className="text-[11px] font-semibold text-[#18324B]/72">
                            (Selesai)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {!canShareContact ? (
                    <p className="mt-3 rounded-[4px] border border-[#18324B]/16 bg-[#FBF9F4] px-3.5 py-3 text-xs text-[#18324B]/80">
                      {detailBooking.status === "pending"
                        ? "Informasi kontak pengemudi tersedia setelah booking disetujui oleh perusahaan penyedia."
                        : "Kontak pengemudi tidak tersedia karena status booking tidak aktif."}
                    </p>
                  ) : detailBooking.driver_contact_status === "unassigned" ||
                    (!driverContact &&
                      detailBooking.driver_contact_status !== "incomplete") ? (
                    <p className="mt-3 rounded-[4px] border border-dashed border-[#18324B]/22 bg-[#FBF9F4] px-3.5 py-3 text-xs text-[#18324B]/72">
                      Pengemudi belum ditugaskan pada perjalanan ini.
                    </p>
                  ) : detailBooking.driver_contact_status === "incomplete" ||
                    !driverContact ||
                    (!driverContact.email && !driverContact.phone_number) ? (
                    <div className="mt-3 space-y-2 rounded-[4px] border border-dashed border-[#18324B]/22 bg-[#FBF9F4] px-3.5 py-3 text-xs text-[#18324B]/80">
                      {driverContact?.full_name && (
                        <p className="font-semibold text-[#18324B]">
                          Pengemudi: {driverContact.full_name}
                        </p>
                      )}
                      <p>
                        Data kontak pengemudi belum lengkap. Silakan hubungi
                        perusahaan penyedia.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-4">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[6px] border border-[#18324B]/20 bg-[#18324B] font-mono text-sm font-bold text-[#F4F1E8]"
                            aria-hidden="true"
                          >
                            {getDriverInitials(driverContact.full_name)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-base font-bold text-[#18324B]">
                              {driverContact.full_name}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#18324B]/74">
                              <span className="font-medium text-[#18324B]">
                                {detailBooking.trip?.provider_company_name ||
                                  detailBooking.provider_company?.name}
                              </span>
                              {detailBooking.trip?.plate_number && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#18324B]">
                                    <Truck
                                      className="h-3.5 w-3.5 text-[#C8754D]"
                                      strokeWidth={1.8}
                                    />
                                    {detailBooking.trip.plate_number} (
                                    {detailBooking.trip.vehicle_type})
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        {driverContact.phone_number && (
                          <a
                            href={`tel:${driverContact.phone_number}`}
                            className="flex min-h-11 items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-3.5 py-2.5 text-xs transition-colors hover:border-[#C8754D] hover:bg-[#ECE7DA]/45"
                          >
                            <Phone
                              className="h-4 w-4 shrink-0 text-[#C8754D]"
                              strokeWidth={1.8}
                            />
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                                Nomor Telepon
                              </p>
                              <p className="mt-0.5 break-all font-mono font-semibold text-[#18324B]">
                                {driverContact.phone_number}
                              </p>
                            </div>
                          </a>
                        )}

                        {driverContact.email && (
                          <a
                            href={`mailto:${driverContact.email}`}
                            className="flex min-h-11 items-center gap-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] px-3.5 py-2.5 text-xs transition-colors hover:border-[#C8754D] hover:bg-[#ECE7DA]/45"
                          >
                            <Mail
                              className="h-4 w-4 shrink-0 text-[#C8754D]"
                              strokeWidth={1.8}
                            />
                            <div className="min-w-0">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#18324B]/60">
                                Email Pengemudi
                              </p>
                              <p className="mt-0.5 break-all font-mono font-semibold text-[#18324B]">
                                {driverContact.email}
                              </p>
                            </div>
                          </a>
                        )}
                      </div>

                      {(!driverContact.phone_number || !driverContact.email) && (
                        <p className="rounded-[4px] border border-[#18324B]/14 bg-[#FBF9F4] px-3 py-2 text-[11px] text-[#18324B]/72">
                          Data kontak pengemudi belum lengkap. Silakan hubungi
                          perusahaan penyedia.
                        </p>
                      )}
                    </div>
                  )}
                </section>

                {/* Trip Reports & Incidents Section (only when booking approved) */}
                {canShareContact && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#18324B]">
                        Laporan Perjalanan ({tripReports.length})
                      </h3>
                      {isJourneyCompleted && (
                        <span className="text-[11px] font-medium text-[#18324B]/68">
                          Arsip perjalanan selesai
                        </span>
                      )}
                    </div>

                    {tripReports.length === 0 ? (
                      <p className="rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 p-4 text-center text-xs text-[#18324B]/68">
                        Belum ada laporan perjalanan dari pengemudi untuk
                        perjalanan ini.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#18324B]/12 overflow-hidden rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4]">
                        {tripReports.map((report) => (
                          <div
                            key={report.id}
                            className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-start sm:justify-between"
                          >
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <ReportTypeBadge type={report.report_type} />
                                <span className="text-xs font-semibold text-[#18324B]">
                                  {report.reported_location}
                                </span>
                              </div>

                              <p className="font-mono text-[11px] text-[#18324B]/66">
                                {formatBookingDateTime(report.reported_at)}
                                {report.driver_name
                                  ? ` · ${report.driver_name}`
                                  : ""}
                              </p>

                              {report.report_type === "incident" && (
                                <p className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#8C3318]/30 bg-[#8C3318]/8 px-2 py-1 text-[11px] font-semibold text-[#8C3318]">
                                  <AlertTriangle
                                    className="h-3.5 w-3.5 shrink-0"
                                    strokeWidth={1.8}
                                  />
                                  Laporan insiden perjalanan — gunakan kontak
                                  pengemudi bila perlu tindak lanjut.
                                </p>
                              )}

                              {report.description && (
                                <p className="break-words text-xs text-[#18324B]/86">
                                  {report.description}
                                </p>
                              )}
                            </div>

                            <div className="shrink-0">
                              {report.has_photo && report.photo_download_url ? (
                                <button
                                  type="button"
                                  onClick={() => setActivePhotoReport(report)}
                                  className={`${consoleSecondaryBtnClass} min-h-11 sm:min-h-9`}
                                >
                                  <FileImage
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.8}
                                    aria-hidden="true"
                                  />
                                  Lihat Foto Bukti
                                </button>
                              ) : (
                                <span className="inline-block text-[11px] text-[#18324B]/55">
                                  Tidak ada foto bukti
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-[#18324B]/14 pt-4">
              <button
                type="button"
                onClick={onClose}
                className={consolePrimaryBtnClass}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>

      {activePhotoReport?.photo_download_url && (
        <DriverAuthorizedPhotoModal
          photoUrl={activePhotoReport.photo_download_url}
          title={`Foto Bukti Laporan (${activePhotoReport.report_type})`}
          subtitle={`${activePhotoReport.reported_location} · ${formatBookingDateTime(activePhotoReport.reported_at)}`}
          onClose={() => setActivePhotoReport(null)}
        />
      )}
    </>
  );
}
