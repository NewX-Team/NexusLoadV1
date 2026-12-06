"use client";

import { useEffect, useState } from "react";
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
          <div>
            <TripStatusBadge status={trip.status} />
            <h2 className="mt-2 text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {trip.origin_location} → {trip.destination_location}
            </h2>
            {(trip.origin_address || trip.destination_address) && (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {trip.origin_address || "-"} → {trip.destination_address || "-"}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
            aria-label="Tutup modal"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {actionError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300"
            >
              {actionError}
            </div>
          )}

          {actionSuccess && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
            >
              {actionSuccess}
            </div>
          )}

          {inspectionWarning && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
              {inspectionWarning}
            </div>
          )}

          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Kendaraan & Inspeksi
              </dt>
              <dd className="mt-1 space-y-1.5">
                <div className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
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
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Pengemudi Ditugaskan
              </dt>
              <dd className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {trip.driver
                  ? `${trip.driver.full_name} (${trip.driver.license_number})`
                  : "Belum ditugaskan"}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Jadwal Rencana
              </dt>
              <dd className="mt-1 text-xs text-zinc-800 dark:text-zinc-200">
                Berangkat:{" "}
                {new Date(trip.planned_departure_at).toLocaleString("id-ID")}
                <br />
                Estimasi Tiba:{" "}
                {new Date(trip.planned_arrival_at).toLocaleString("id-ID")}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Waktu Aktual
              </dt>
              <dd className="mt-1 text-xs text-zinc-800 dark:text-zinc-200">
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
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Kapasitas Ditawarkan
              </dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {trip.offered_weight_kg.toLocaleString("id-ID")} kg /{" "}
                {trip.offered_volume_m3.toLocaleString("id-ID")} m³
              </dd>
            </div>

            <div>
              <dt className="text-xs text-zinc-500 dark:text-zinc-400">
                Batas Maks. Kendaraan
              </dt>
              <dd className="mt-1 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                {trip.vehicle
                  ? `${trip.vehicle.max_weight_kg.toLocaleString("id-ID")} kg / ${trip.vehicle.max_volume_m3.toLocaleString("id-ID")} m³`
                  : "-"}
              </dd>
            </div>
          </dl>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Laporan Pengemudi ({reports.length})
            </h3>

            {isLoadingDetail ? (
              <p className="text-xs text-zinc-500">Memuat laporan...</p>
            ) : reports.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Belum ada laporan perjalanan dari pengemudi.
              </p>
            ) : (
              <div className="space-y-2.5">
                {reports.map((report) => (
                  <div
                    key={report.id}
                    className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReportTypeBadge type={report.report_type} />
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {report.reported_location}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {new Date(report.reported_at).toLocaleString("id-ID")}
                        {report.driver_name ? ` • ${report.driver_name}` : ""}
                      </p>
                      {report.description && (
                        <p className="text-xs text-zinc-700 dark:text-zinc-300">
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
                        className="shrink-0 cursor-pointer rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200"
                      >
                        Lihat Foto Bukti
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300"
            >
              Tutup
            </button>

            <div className="flex flex-wrap gap-2">
              {(trip.status === "draft" || trip.status === "scheduled") && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void handleCancel()}
                  className="cursor-pointer rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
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
                    className="cursor-pointer rounded-xl border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200"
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
                    className="cursor-pointer rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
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
