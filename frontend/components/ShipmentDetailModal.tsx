"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  cancelCompanyShipment,
  fetchCompanyShipmentDetail,
  formatShipmentDateTime,
  type ShipmentRecord,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";

interface ShipmentDetailModalProps {
  shipmentId: string;
  initialShipment: ShipmentRecord;
  onClose: () => void;
  onEdit: (shipment: ShipmentRecord) => void;
  onShipmentChanged: () => void;
}

export function ShipmentDetailModal({
  shipmentId,
  initialShipment,
  onClose,
  onEdit,
  onShipmentChanged,
}: ShipmentDetailModalProps) {
  const [shipment, setShipment] = useState<ShipmentRecord>(initialShipment);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetchCompanyShipmentDetail(shipmentId, controller.signal).then((res) => {
      if (!active || controller.signal.aborted) return;
      setLoadingDetail(false);
      if (res.ok) {
        setShipment(res.data.shipment);
      } else {
        setActionError(res.message);
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shipmentId]);

  async function handleConfirmCancel() {
    setActionError("");
    setActionSuccess("");
    setIsCancelling(true);

    const res = await cancelCompanyShipment(shipment.id);
    setIsCancelling(false);
    setConfirmingCancel(false);

    if (!res.ok) {
      setActionError(res.message);
      return;
    }

    setShipment(res.data.shipment);
    setActionSuccess("Permintaan pengiriman berhasil dibatalkan.");
    onShipmentChanged();
  }

  const canModify = shipment.status === "open" && !shipment.has_active_booking;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ShipmentStatusBadge status={shipment.status} />
              <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                #{shipment.id.slice(0, 8)}
              </span>
            </div>
            <h2 className="text-xl font-bold text-zinc-950 dark:text-zinc-50">
              {shipment.origin_location} → {shipment.destination_location}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {loadingDetail && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Memuat detail terbaru...
            </p>
          )}

          {actionError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {actionError}
            </div>
          )}

          {actionSuccess && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {actionSuccess}
            </div>
          )}

          <dl className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-800/40">
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Jenis Barang</dt>
              <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {shipment.cargo_type}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">
                Jenis Kendaraan Diperlukan
              </dt>
              <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {shipment.required_vehicle_type || "Fleksibel / Tidak ditentukan"}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">
                Berat & Volume
              </dt>
              <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                {shipment.volume_m3} m³
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Dibuat Pada</dt>
              <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                {formatShipmentDateTime(shipment.created_at)}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">
                Jadwal Pickup
              </dt>
              <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {formatShipmentDateTime(shipment.pickup_scheduled_at)}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">
                Deadline Pengiriman
              </dt>
              <dd className="mt-0.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {formatShipmentDateTime(shipment.delivery_deadline_at)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-zinc-500 dark:text-zinc-400">
                Catatan Tambahan
              </dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
                {shipment.notes || "-"}
              </dd>
            </div>
          </dl>

          <p className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/40 dark:text-zinc-400">
            Aturan MVP: satu shipment request akan dipenuhi oleh satu booking
            penuh. Status <strong>matched</strong>, <strong>in_transit</strong>,
            dan <strong>completed</strong> akan dikelola otomatis oleh modul
            Booking System.
          </p>

          {confirmingCancel && canModify && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/60 dark:bg-red-950/30">
              <p className="text-xs font-semibold text-red-800 dark:text-red-200">
                Konfirmasi Pembatalan Permintaan
              </p>
              <p className="mt-1 text-xs text-red-700 dark:text-red-300">
                Permintaan yang sudah dibatalkan tidak dapat diaktifkan atau
                diedit kembali.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleConfirmCancel}
                  disabled={isCancelling}
                  className="rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {isCancelling ? "Membatalkan..." : "Ya, Batalkan Permintaan"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingCancel(false)}
                  disabled={isCancelling}
                  className="rounded-xl border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                >
                  Kembali
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <div className="flex flex-wrap gap-2">
              {shipment.status === "open" && (
                <Link
                  href={`/dashboard/bookings?shipmentRequestId=${shipment.id}&tab=search`}
                  className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  Cari Trip
                </Link>
              )}
              {canModify && (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(shipment)}
                    className="rounded-xl border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    Edit Permintaan
                  </button>
                  {!confirmingCancel && (
                    <button
                      type="button"
                      onClick={() => setConfirmingCancel(true)}
                      className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    >
                      Batalkan Permintaan
                    </button>
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
