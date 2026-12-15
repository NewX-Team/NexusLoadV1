"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import {
  cancelCompanyShipment,
  fetchCompanyShipmentDetail,
  formatShipmentDateTime,
  type InterestedOfferRecord,
  type MatchingReturnTripRecord,
  type ShipmentRecord,
} from "@/lib/api/shipments";
import { ShipmentStatusBadge } from "@/components/ShipmentStatusBadge";
import {
  ConsoleAlert,
  consoleAccentBtnClass,
  consoleDangerBtnClass,
  consolePrimaryBtnClass,
  consoleSecondaryBtnClass,
} from "@/components/ConsolePrimitives";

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

  const groupedInterestedProviders = useMemo(() => {
    const offers = shipment.interested_offers ?? [];
    const byCompany = new Map<
      string,
      {
        provider_company: InterestedOfferRecord["provider_company"];
        offer_status: string;
        first_trips: InterestedOfferRecord["first_trip"][];
        matching_return_trips: MatchingReturnTripRecord[];
        seenFirstTripIds: Set<string>;
        seenReturnTripIds: Set<string>;
      }
    >();

    for (const offer of offers) {
      const companyId = offer.provider_company.id;
      let entry = byCompany.get(companyId);
      if (!entry) {
        entry = {
          provider_company: offer.provider_company,
          offer_status: offer.offer_status,
          first_trips: [],
          matching_return_trips: [],
          seenFirstTripIds: new Set<string>(),
          seenReturnTripIds: new Set<string>(),
        };
        byCompany.set(companyId, entry);
      }

      if (
        offer.first_trip?.id &&
        !entry.seenFirstTripIds.has(offer.first_trip.id)
      ) {
        entry.seenFirstTripIds.add(offer.first_trip.id);
        entry.first_trips.push(offer.first_trip);
      }

      for (const returnTrip of offer.matching_return_trips ?? []) {
        if (!entry.seenReturnTripIds.has(returnTrip.id)) {
          entry.seenReturnTripIds.add(returnTrip.id);
          entry.matching_return_trips.push(returnTrip);
        }
      }
    }

    return Array.from(byCompany.values());
  }, [shipment.interested_offers]);

  const showInterestedSection =
    shipment.status === "open" || groupedInterestedProviders.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2133]/70 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[6px] border border-[#18324B]/25 bg-[#FBF9F4] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[#18324B]/14 pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ShipmentStatusBadge status={shipment.status} />
              <span className="font-mono text-xs text-[#18324B]/60">
                #{shipment.id.slice(0, 8)}
              </span>
            </div>
            <h2 className="text-xl font-bold text-[#18324B]">
              {shipment.origin_location} → {shipment.destination_location}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[6px] border border-[#18324B]/18 text-[#18324B]/70 transition-colors hover:bg-[#ECE7DA] hover:text-[#18324B] sm:min-h-8 sm:min-w-8"
            aria-label="Tutup modal"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {loadingDetail && (
            <p className="text-xs text-[#18324B]/65">Memuat detail terbaru...</p>
          )}

          {actionError && (
            <ConsoleAlert tone="error" className="text-xs">
              {actionError}
            </ConsoleAlert>
          )}

          {actionSuccess && (
            <ConsoleAlert tone="success" className="text-xs">
              {actionSuccess}
            </ConsoleAlert>
          )}

          <dl className="grid gap-3 rounded-[6px] border border-[#18324B]/16 bg-[#ECE7DA]/45 p-4 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Jenis Barang
              </dt>
              <dd className="mt-0.5 font-semibold text-[#18324B]">
                {shipment.cargo_type}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Jenis Kendaraan Diperlukan
              </dt>
              <dd className="mt-0.5 font-semibold text-[#18324B]">
                {shipment.required_vehicle_type || "Fleksibel / Tidak ditentukan"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Berat & Volume
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                {shipment.weight_kg.toLocaleString("id-ID")} kg ·{" "}
                {shipment.volume_m3} m³
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Dibuat Pada
              </dt>
              <dd className="mt-0.5 font-mono font-medium text-[#18324B]">
                {formatShipmentDateTime(shipment.created_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Jadwal Pickup
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                {formatShipmentDateTime(shipment.pickup_scheduled_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Deadline Pengiriman
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#18324B]">
                {formatShipmentDateTime(shipment.delivery_deadline_at)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/60">
                Catatan Tambahan
              </dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-[#18324B]/85">
                {shipment.notes || "-"}
              </dd>
            </div>
          </dl>

          <p className="rounded-[6px] border border-[#18324B]/16 bg-[#F4F1E8]/80 px-3.5 py-2.5 text-xs text-[#18324B]/74">
            Aturan MVP: satu shipment request akan dipenuhi oleh satu booking
            penuh. Status <strong>matched</strong>, <strong>in_transit</strong>,
            dan <strong>completed</strong> akan dikelola otomatis oleh modul
            Booking System.
          </p>

          {showInterestedSection && (
            <section
              aria-labelledby="interested-offers-heading"
              className="space-y-3 rounded-[6px] border border-[#18324B]/18 bg-[#F4F1E8]/65 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18324B]/12 pb-2.5">
                <h3
                  id="interested-offers-heading"
                  className="text-xs font-bold uppercase tracking-[0.06em] text-[#18324B]"
                >
                  Perusahaan Berminat dari AI Backhaul
                </h3>
                <span className="inline-flex rounded-[4px] border border-[#18324B]/20 bg-[#FBF9F4] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#18324B]">
                  {groupedInterestedProviders.length} perusahaan
                </span>
              </div>

              {loadingDetail && groupedInterestedProviders.length === 0 ? (
                <p className="text-xs text-[#18324B]/65">
                  Memeriksa penawaran AI Backhaul...
                </p>
              ) : groupedInterestedProviders.length === 0 ? (
                <p className="text-xs text-[#18324B]/70">
                  Belum ada perusahaan yang menyatakan minat melalui AI Backhaul
                  untuk permintaan ini.
                </p>
              ) : (
                <div className="space-y-3">
                  {groupedInterestedProviders.map((provider) => (
                    <article
                      key={provider.provider_company.id}
                      className="space-y-3 rounded-[6px] border border-[#18324B]/18 bg-[#FBF9F4] p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-[#18324B]">
                              {provider.provider_company.name}
                            </p>
                            {provider.provider_company.verification_status && (
                              <span className="inline-flex rounded-[4px] border border-[#18324B]/24 bg-[#18324B] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#F4F1E8]">
                                {provider.provider_company
                                  .verification_status === "verified"
                                  ? "Terverifikasi"
                                  : provider.provider_company
                                      .verification_status}
                              </span>
                            )}
                          </div>
                          <span className="inline-flex rounded-[4px] border border-[#C8754D]/45 bg-[#C8754D]/12 px-2 py-0.5 text-[11px] font-semibold text-[#8C3F19]">
                            Provider Tertarik — Belum Booking
                          </span>
                        </div>
                      </div>

                      {provider.first_trips.length > 0 && (
                        <div className="rounded-[4px] border border-[#18324B]/12 bg-[#ECE7DA]/45 px-3 py-2 text-[11px] text-[#18324B]/78">
                          <p className="font-semibold text-[#18324B]">
                            Konteks rekomendasi AI (Trip asal provider):
                          </p>
                          <ul className="mt-1 space-y-1">
                            {provider.first_trips.map((firstTrip) => (
                              <li
                                key={firstTrip.id}
                                className="flex flex-wrap items-center justify-between gap-2"
                              >
                                <span className="font-medium text-[#18324B]">
                                  {firstTrip.origin_location} →{" "}
                                  {firstTrip.destination_location}
                                </span>
                                <span className="font-mono text-[10px] text-[#18324B]/70">
                                  {formatShipmentDateTime(
                                    firstTrip.planned_departure_at
                                  )}{" "}
                                  →{" "}
                                  {formatShipmentDateTime(
                                    firstTrip.planned_arrival_at
                                  )}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {provider.matching_return_trips.length === 0 ? (
                        <p className="rounded-[4px] border border-dashed border-[#18324B]/20 bg-[#F4F1E8]/70 px-3 py-2.5 text-xs leading-relaxed text-[#18324B]/75">
                          Provider tertarik dengan permintaan Anda, tetapi belum
                          mempublikasikan jadwal trip balik yang memenuhi
                          kebutuhan shipment ini.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#18324B]/72">
                            Trip Balik Kompatibel (Trip 2)
                          </p>
                          {provider.matching_return_trips.map((trip) => (
                            <div
                              key={trip.id}
                              className="flex flex-col gap-3 rounded-[5px] border border-[#18324B]/18 bg-[#F4F1E8]/75 p-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 space-y-1 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[#18324B]">
                                    {trip.origin_location} →{" "}
                                    {trip.destination_location}
                                  </span>
                                  <span className="inline-flex rounded-[4px] border border-[#18324B]/18 bg-[#ECE7DA] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#18324B]">
                                    {trip.vehicle.vehicle_type} ·{" "}
                                    {trip.vehicle.plate_number}
                                  </span>
                                </div>
                                <p className="font-mono text-[11px] text-[#18324B]/75">
                                  Berangkat:{" "}
                                  {formatShipmentDateTime(
                                    trip.planned_departure_at
                                  )}{" "}
                                  · Tiba:{" "}
                                  {formatShipmentDateTime(
                                    trip.planned_arrival_at
                                  )}
                                </p>
                                <p className="font-mono text-[11px] font-semibold text-[#9A4B28]">
                                  Sisa kapasitas:{" "}
                                  {trip.remaining_weight_kg.toLocaleString(
                                    "id-ID"
                                  )}{" "}
                                  kg · {trip.remaining_volume_m3} m³{" "}
                                  <span className="font-normal text-[#18324B]/65">
                                    (Penawaran:{" "}
                                    {trip.offered_weight_kg.toLocaleString(
                                      "id-ID"
                                    )}{" "}
                                    kg · {trip.offered_volume_m3} m³)
                                  </span>
                                </p>
                              </div>

                              <Link
                                href={`/dashboard/bookings?shipmentRequestId=${shipment.id}&tripId=${trip.id}&tab=search`}
                                className={`${consoleAccentBtnClass} shrink-0`}
                              >
                                Ajukan Booking
                              </Link>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {confirmingCancel && canModify && (
            <div className="rounded-[6px] border border-[#8C3318]/45 bg-[#8C3318]/10 p-4">
              <p className="text-xs font-semibold text-[#7C2D12]">
                Konfirmasi Pembatalan Permintaan
              </p>
              <p className="mt-1 text-xs text-[#7C2D12]/85">
                Permintaan yang sudah dibatalkan tidak dapat diaktifkan atau
                diedit kembali.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleConfirmCancel}
                  disabled={isCancelling}
                  className={consoleDangerBtnClass}
                >
                  {isCancelling ? "Membatalkan..." : "Ya, Batalkan Permintaan"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingCancel(false)}
                  disabled={isCancelling}
                  className={consoleSecondaryBtnClass}
                >
                  Kembali
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#18324B]/14 pt-4">
            <div className="flex flex-wrap gap-2">
              {shipment.status === "open" && (
                <Link
                  href={`/dashboard/bookings?shipmentRequestId=${shipment.id}&tab=search`}
                  className={consoleAccentBtnClass}
                >
                  Cari Trip
                </Link>
              )}
              {shipment.approved_booking_id && (
                <Link
                  href={`/dashboard/bookings?tab=outgoing&bookingId=${shipment.approved_booking_id}`}
                  className={consolePrimaryBtnClass}
                >
                  Lihat Detail Booking &amp; Kontak Pengemudi
                </Link>
              )}
              {canModify && (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(shipment)}
                    className={consoleSecondaryBtnClass}
                  >
                    Edit Permintaan
                  </button>
                  {!confirmingCancel && (
                    <button
                      type="button"
                      onClick={() => setConfirmingCancel(true)}
                      className={consoleDangerBtnClass}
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
              className={consolePrimaryBtnClass}
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
