"use client";

import { useEffect, useState } from "react";
import { FileImage, X } from "lucide-react";
import { openAuthorizedDocument } from "@/lib/api/company";
import {
  cancelCompanyTrip,
  fetchCompanyTripDetail,
  publishCompanyTrip,
  type TripRecord,
  type TripReportRecord,
} from "@/lib/api/trips";
import { InspectionStatusBadge } from "@/components/VehicleStatusBadges";
import { ReportTypeBadge, TripStatusBadge } from "@/components/TripStatusBadge";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

interface TripDetailModalProps {
  tripId: string;
  initialTrip: TripRecord;
  isCompanyVerified: boolean;
  onClose: () => void;
  onEdit: (trip: TripRecord) => void;
  onTripChanged: () => void;
}

export function TripDetailModal({
  tripId,
  initialTrip,
  isCompanyVerified,
  onClose,
  onEdit,
  onTripChanged,
}: TripDetailModalProps) {
  const [trip, setTrip] = useState<TripRecord>(initialTrip);
  const [reports, setReports] = useState<TripReportRecord[]>([]);
  const [isLoadingDetail, setIsLoadingDetail] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [inspectionWarning, setInspectionWarning] = useState<string | null>(
    null
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCompanyTripDetail(tripId, controller.signal).then((res) => {
      if (!active || controller.signal.aborted) return;
      setIsLoadingDetail(false);
      if (res.ok) {
        setTrip(res.data.trip);
        setReports(res.data.reports);
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [tripId]);

  async function handlePublish() {
    setIsProcessing(true);
    setActionError(null);
    setActionSuccess(null);
    setInspectionWarning(null);

    const res = await publishCompanyTrip(trip.id);
    if (!res.ok) {
      setIsProcessing(false);
      setActionError(res.message);
      return;
    }

    setIsProcessing(false);
    setTrip(res.data.trip);
    setInspectionWarning(res.data.inspection_warning);
    setActionSuccess("Perjalanan berhasil dipublikasikan (scheduled).");
    onTripChanged();
  }

  async function handleCancel() {
    setIsProcessing(true);
    setActionError(null);
    setActionSuccess(null);

    const res = await cancelCompanyTrip(trip.id);
    if (!res.ok) {
      setIsProcessing(false);
      setActionError(res.message);
      return;
    }

    setIsProcessing(false);
    setTrip(res.data.trip);
    setActionSuccess("Perjalanan berhasil dibatalkan.");
    onTripChanged();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div className="min-w-0">
            <TripStatusBadge status={trip.status} />
            <h2 className="mt-2 text-xl font-bold text-[#18324B]">
              {trip.origin_location} → {trip.destination_location}
            </h2>
            {(trip.origin_address || trip.destination_address) && (
              <p className="mt-1 text-xs text-[#18324B]/68">
                {trip.origin_address || "-"} → {trip.destination_address || "-"}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {actionError && <ConsoleAlert tone="error">{actionError}</ConsoleAlert>}

          {actionSuccess && (
            <ConsoleAlert tone="success">{actionSuccess}</ConsoleAlert>
          )}

          {inspectionWarning && (
            <ConsoleAlert tone="warning" className="text-xs">
              {inspectionWarning}
            </ConsoleAlert>
          )}

          <dl className="grid grid-cols-1 gap-4 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Kendaraan & Inspeksi
              </dt>
              <dd className="mt-1 space-y-1.5">
                <div className="font-mono text-sm font-semibold text-[#18324B]">
                  {trip.vehicle?.plate_number} ({trip.vehicle?.vehicle_type})
                </div>
                {trip.vehicle && (
                  <InspectionStatusBadge
                    status={trip.vehicle.inspection_status}
                  />
                )}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Pengemudi Ditugaskan
              </dt>
              <dd className="mt-1 space-y-1 text-sm font-semibold text-[#18324B]">
                <div>
                  {trip.driver
                    ? `${trip.driver.full_name} (${trip.driver.license_number})`
                    : "Belum ditugaskan"}
                </div>
                {trip.driver && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-normal text-[#18324B]/78">
                    {trip.driver.phone_number && (
                      <a
                        href={`tel:${trip.driver.phone_number}`}
                        className="font-mono underline decoration-[#18324B]/30 hover:text-[#9A4B28]"
                      >
                        {trip.driver.phone_number}
                      </a>
                    )}
                    {trip.driver.email && (
                      <a
                        href={`mailto:${trip.driver.email}`}
                        className="break-all font-mono underline decoration-[#18324B]/30 hover:text-[#9A4B28]"
                      >
                        {trip.driver.email}
                      </a>
                    )}
                  </div>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Jadwal Rencana
              </dt>
              <dd className="mt-1 font-mono text-xs text-[#18324B]/82">
                Berangkat:{" "}
                {new Date(trip.planned_departure_at).toLocaleString("id-ID")}
                <br />
                Estimasi Tiba:{" "}
                {new Date(trip.planned_arrival_at).toLocaleString("id-ID")}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Waktu Aktual
              </dt>
              <dd className="mt-1 font-mono text-xs text-[#18324B]/82">
                Berangkat:{" "}
                {trip.actual_departure_at
                  ? new Date(trip.actual_departure_at).toLocaleString("id-ID")
                  : "-"}
                <br />
                Tiba:{" "}
                {trip.actual_arrival_at
                  ? new Date(trip.actual_arrival_at).toLocaleString("id-ID")
                  : "-"}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Kapasitas Ditawarkan
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-[#18324B]">
                {trip.offered_weight_kg.toLocaleString("id-ID")} kg ·{" "}
                {trip.offered_volume_m3.toLocaleString("id-ID")} m³
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Batas Maks. Kendaraan
              </dt>
              <dd className="mt-1 font-mono text-xs text-[#18324B]/75">
                {trip.vehicle
                  ? `${trip.vehicle.max_weight_kg.toLocaleString("id-ID")} kg · ${trip.vehicle.max_volume_m3.toLocaleString("id-ID")} m³`
                  : "-"}
              </dd>
            </div>
          </dl>

          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#18324B]">
              Laporan Pengemudi ({reports.length})
            </h3>

            {isLoadingDetail ? (
              <p className="text-xs text-[#18324B]/65">Memuat laporan...</p>
            ) : reports.length === 0 ? (
              <p className="rounded-[6px] border border-dashed border-[#18324B]/22 bg-[#F4F1E8]/60 p-4 text-center text-xs text-[#18324B]/65">
                Belum ada laporan perjalanan dari pengemudi.
              </p>
            ) : (
              <div className="divide-y divide-[#18324B]/12 overflow-hidden rounded-[6px] border border-[#18324B]/16 bg-[#FBF9F4]">
                {reports.map((report) => (
                  <div
                    key={report.id}
                    className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReportTypeBadge type={report.report_type} />
                        <span className="text-xs font-semibold text-[#18324B]">
                          {report.reported_location}
                        </span>
                      </div>
                      <p className="font-mono text-xs text-[#18324B]/65">
                        {new Date(report.reported_at).toLocaleString("id-ID")}
                        {report.driver_name ? ` · ${report.driver_name}` : ""}
                      </p>
                      {report.description && (
                        <p className="text-xs text-[#18324B]/85">
                          {report.description}
                        </p>
                      )}
                    </div>

                    {report.photo_download_url && (
                      <button
                        type="button"
                        onClick={() =>
                          void openAuthorizedDocument(
                            report.photo_download_url!,
                            {
                              download: false,
                              filename: `report-${report.id.slice(0, 6)}`,
                            }
                          )
                        }
                        className={consoleSecondaryBtnClass}
                      >
                        <FileImage
                          className="h-3.5 w-3.5"
                          strokeWidth={1.8}
                          aria-hidden="true"
                        />
                        Lihat Foto Bukti
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#18324B]/14 pt-4">
            <button
              type="button"
              onClick={onClose}
              className={consoleSecondaryBtnClass}
            >
              Tutup
            </button>

            <div className="flex flex-wrap gap-2">
              {(trip.status === "draft" || trip.status === "scheduled") && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void handleCancel()}
                  className={consoleDangerBtnClass}
                >
                  Batalkan Trip
                </button>
              )}

              {trip.status === "draft" && (
                <>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onEdit(trip)}
                    className={consoleSecondaryBtnClass}
                  >
                    Edit Draft
                  </button>

                  <button
                    type="button"
                    disabled={isProcessing || !isCompanyVerified}
                    title={
                      !isCompanyVerified
                        ? "Perusahaan harus berstatus verified untuk mempublikasikan perjalanan"
                        : undefined
                    }
                    onClick={() => void handlePublish()}
                    className={consoleAccentBtnClass}
                  >
                    {isProcessing ? "Memproses..." : "Publikasikan"}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
