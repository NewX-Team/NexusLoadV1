import { getDatabasePool } from "../config/database.js";
import { getCompanyProfileByUserId } from "./companyService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ALLOWED_BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "rejected",
];

export const ACTIVE_BOOKING_STATUSES = [
  "confirmed",
  "in_progress",
  "completed",
];

/**
 * Custom error untuk proses Booking System.
 */
export class BookingError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "BOOKING_ERROR", details = null } = {}
  ) {
    super(message);
    this.name = "BookingError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function assertValidBookingUuid(id, label = "ID") {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new BookingError(`Invalid ${label} format`, {
      statusCode: 400,
      code: "INVALID_UUID",
    });
  }
}

export function normalizeLocationText(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function resolveCompanyForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new BookingError(
      "Company profile must be completed before managing bookings",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }
  return profile.company;
}

import { insertCompanyNotifications } from "./notificationService.js";
export { insertCompanyNotifications };

function serializeAvailableTrip(row) {
  const offeredWeight = Number(row.offered_weight_kg);
  const offeredVolume = Number(row.offered_volume_m3);
  const allocatedWeight = Number(row.allocated_weight_kg ?? 0);
  const allocatedVolume = Number(row.allocated_volume_m3 ?? 0);

  return {
    id: row.id,
    company_id: row.company_id,
    origin_location: row.origin_location,
    destination_location: row.destination_location,
    origin_address: row.origin_address,
    destination_address: row.destination_address,
    planned_departure_at: row.planned_departure_at,
    planned_arrival_at: row.planned_arrival_at,
    offered_weight_kg: offeredWeight,
    offered_volume_m3: offeredVolume,
    allocated_weight_kg: allocatedWeight,
    allocated_volume_m3: allocatedVolume,
    remaining_weight_kg: Number((offeredWeight - allocatedWeight).toFixed(2)),
    remaining_volume_m3: Number((offeredVolume - allocatedVolume).toFixed(3)),
    status: row.status,
    already_requested_pending: Boolean(row.already_requested_pending),
    provider_company: {
      id: row.provider_company_id,
      name: row.provider_company_name,
      industry_category: row.provider_industry_category,
      verification_status: row.provider_verification_status,
    },
    vehicle: {
      id: row.vehicle_id,
      plate_number: row.vehicle_plate_number,
      vehicle_type: row.vehicle_type,
      max_weight_kg: Number(row.vehicle_max_weight_kg),
      max_volume_m3: Number(row.vehicle_max_volume_m3),
      inspection_status: row.vehicle_inspection_status,
    },
  };
}

function canShareDriverContact(row, currentCompanyId) {
  if (!row || !ACTIVE_BOOKING_STATUSES.includes(row.status)) {
    return false;
  }
  return (
    currentCompanyId === row.requester_company_id ||
    currentCompanyId === row.provider_company_id
  );
}

function getDriverContactStatus(row, currentCompanyId) {
  if (!canShareDriverContact(row, currentCompanyId)) {
    return row?.status === "pending" ? "pending_approval" : "unavailable";
  }
  if (!row.trip_driver_user_id) {
    return "unassigned";
  }
  const hasName =
    typeof row.driver_full_name === "string" &&
    row.driver_full_name.trim().length > 0;
  const hasEmail =
    typeof row.driver_email === "string" &&
    row.driver_email.trim().length > 0;
  const hasPhone =
    typeof row.driver_phone_number === "string" &&
    row.driver_phone_number.trim().length > 0;

  if (!hasName || (!hasEmail && !hasPhone)) {
    return "incomplete";
  }
  if (!hasEmail || !hasPhone) {
    return "partial";
  }
  return "available";
}

function buildDriverContactDto(row, currentCompanyId) {
  if (!canShareDriverContact(row, currentCompanyId)) {
    return null;
  }
  if (!row.trip_driver_user_id || !row.driver_full_name) {
    return null;
  }
  return {
    full_name: row.driver_full_name,
    email:
      typeof row.driver_email === "string" && row.driver_email.trim().length > 0
        ? row.driver_email
        : null,
    phone_number:
      typeof row.driver_phone_number === "string" &&
      row.driver_phone_number.trim().length > 0
        ? row.driver_phone_number
        : null,
    profile_photo_url: null,
  };
}

function serializeBookingTripReport(row) {
  return {
    id: row.id,
    trip_id: row.trip_id,
    driver_name: row.driver_full_name || null,
    report_type: row.report_type,
    reported_location: row.reported_location,
    description: row.description,
    has_photo: Boolean(row.photo_url),
    photo_download_url: row.photo_url
      ? `/api/trips/${row.trip_id}/reports/${row.id}/photo`
      : null,
    reported_at: row.reported_at,
  };
}

function serializeBooking(row, currentCompanyId, tripReports = undefined) {
  return {
    id: row.id,
    shipment_request_id: row.shipment_request_id,
    trip_id: row.trip_id,
    provider_company_id: row.provider_company_id,
    requester_company_id: row.requester_company_id,
    role_for_current_company:
      currentCompanyId === row.provider_company_id ? "provider" : "requester",
    allocated_weight_kg: Number(row.allocated_weight_kg),
    allocated_volume_m3: Number(row.allocated_volume_m3),
    agreed_price_idr:
      row.agreed_price_idr !== null && row.agreed_price_idr !== undefined
        ? Number(row.agreed_price_idr)
        : null,
    status: row.status,
    agreed_at: row.agreed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    provider_company: row.provider_company_name
      ? {
          id: row.provider_company_id,
          name: row.provider_company_name,
          verification_status: row.provider_verification_status,
        }
      : undefined,
    requester_company: row.requester_company_name
      ? {
          id: row.requester_company_id,
          name: row.requester_company_name,
          verification_status: row.requester_verification_status,
        }
      : undefined,
    shipment: row.shipment_origin_location
      ? {
          id: row.shipment_request_id,
          origin_location: row.shipment_origin_location,
          destination_location: row.shipment_destination_location,
          pickup_scheduled_at: row.shipment_pickup_scheduled_at,
          delivery_deadline_at: row.shipment_delivery_deadline_at,
          cargo_type: row.shipment_cargo_type,
          weight_kg: Number(row.shipment_weight_kg),
          volume_m3: Number(row.shipment_volume_m3),
          required_vehicle_type: row.shipment_required_vehicle_type,
          status: row.shipment_status,
          notes: row.shipment_notes,
        }
      : undefined,
    trip: row.trip_origin_location
      ? {
          id: row.trip_id,
          origin_location: row.trip_origin_location,
          destination_location: row.trip_destination_location,
          planned_departure_at: row.trip_planned_departure_at,
          planned_arrival_at: row.trip_planned_arrival_at,
          actual_departure_at: row.trip_actual_departure_at,
          actual_arrival_at: row.trip_actual_arrival_at,
          offered_weight_kg: Number(row.trip_offered_weight_kg),
          offered_volume_m3: Number(row.trip_offered_volume_m3),
          status: row.trip_status,
          vehicle_type: row.trip_vehicle_type ?? undefined,
          plate_number: row.trip_plate_number ?? undefined,
          provider_company_name: row.provider_company_name ?? undefined,
        }
      : undefined,
    driver_contact_status: getDriverContactStatus(row, currentCompanyId),
    driver_contact: buildDriverContactDto(row, currentCompanyId),
    ...(tripReports !== undefined ? { trip_reports: tripReports } : {}),
  };
}

/**
 * Validasi kesesuaian trip terhadap shipment (rute, jadwal, tipe kendaraan, verifikasi provider, sisa kapasitas).
 */
function assertTripMatchesShipmentCriteria(tripRow, shipmentRow, allocated) {
  if (tripRow.company_id === shipmentRow.requester_company_id) {
    throw new BookingError(
      "Cannot book a trip owned by your own company",
      {
        statusCode: 400,
        code: "SELF_BOOKING_NOT_ALLOWED",
      }
    );
  }

  if (tripRow.provider_verification_status !== "verified") {
    throw new BookingError(
      "Provider company must be verified to accept bookings",
      {
        statusCode: 409,
        code: "PROVIDER_NOT_VERIFIED",
      }
    );
  }

  if (tripRow.status !== "scheduled") {
    throw new BookingError(
      `Trip is not scheduled for booking (current status: '${tripRow.status}')`,
      {
        statusCode: 409,
        code: "TRIP_NOT_SCHEDULED",
      }
    );
  }

  if (!tripRow.driver_user_id) {
    throw new BookingError(
      "Trip must have an assigned driver before it can be booked",
      {
        statusCode: 409,
        code: "DRIVER_REQUIRED_FOR_BOOKING",
      }
    );
  }

  if (
    tripRow.driver_company_id &&
    tripRow.driver_company_id !== tripRow.company_id
  ) {
    throw new BookingError(
      "Assigned driver does not belong to the provider company",
      {
        statusCode: 409,
        code: "DRIVER_COMPANY_MISMATCH",
      }
    );
  }

  if (tripRow.driver_is_active === false) {
    throw new BookingError("Assigned driver account is inactive", {
      statusCode: 409,
      code: "DRIVER_INACTIVE",
    });
  }

  const nowMs = Date.now();
  const tripDepartureMs = new Date(tripRow.planned_departure_at).getTime();
  const tripArrivalMs = new Date(tripRow.planned_arrival_at).getTime();
  const shipmentPickupMs = new Date(shipmentRow.pickup_scheduled_at).getTime();
  const shipmentDeadlineMs = new Date(shipmentRow.delivery_deadline_at).getTime();

  if (tripDepartureMs <= nowMs) {
    throw new BookingError("Trip departure time has already passed", {
      statusCode: 409,
      code: "TRIP_DEPARTURE_PASSED",
    });
  }

  if (
    normalizeLocationText(tripRow.origin_location) !==
      normalizeLocationText(shipmentRow.origin_location) ||
    normalizeLocationText(tripRow.destination_location) !==
      normalizeLocationText(shipmentRow.destination_location)
  ) {
    throw new BookingError(
      "Trip route does not match shipment origin and destination",
      {
        statusCode: 400,
        code: "ROUTE_MISMATCH",
      }
    );
  }

  if (tripDepartureMs < shipmentPickupMs) {
    throw new BookingError(
      "Trip departure cannot be earlier than shipment pickup schedule",
      {
        statusCode: 400,
        code: "TRIP_BEFORE_PICKUP",
      }
    );
  }

  if (tripArrivalMs > shipmentDeadlineMs) {
    throw new BookingError(
      "Trip arrival exceeds shipment delivery deadline",
      {
        statusCode: 400,
        code: "TRIP_EXCEEDS_DEADLINE",
      }
    );
  }

  if (
    shipmentRow.required_vehicle_type &&
    shipmentRow.required_vehicle_type.trim().length > 0 &&
    normalizeLocationText(tripRow.vehicle_type) !==
      normalizeLocationText(shipmentRow.required_vehicle_type)
  ) {
    throw new BookingError(
      `Trip vehicle type '${tripRow.vehicle_type}' does not match required '${shipmentRow.required_vehicle_type}'`,
      {
        statusCode: 400,
        code: "VEHICLE_TYPE_MISMATCH",
      }
    );
  }

  const remainingWeight =
    Number(tripRow.offered_weight_kg) - Number(allocated.allocated_weight_kg || 0);
  const remainingVolume =
    Number(tripRow.offered_volume_m3) - Number(allocated.allocated_volume_m3 || 0);
  const requiredWeight = Number(shipmentRow.weight_kg);
  const requiredVolume = Number(shipmentRow.volume_m3);

  if (remainingWeight < requiredWeight || remainingVolume < requiredVolume) {
    throw new BookingError(
      "Trip remaining capacity is insufficient for this shipment",
      {
        statusCode: 409,
        code: "INSUFFICIENT_TRIP_CAPACITY",
      }
    );
  }
}

/**
 * Mengecek apakah sebuah trip memenuhi seluruh syarat booking untuk shipment terkait.
 */
export function isTripCompatibleForShipment(tripRow, shipmentRow, allocated = {}) {
  try {
    assertTripMatchesShipmentCriteria(tripRow, shipmentRow, allocated);
    return true;
  } catch (error) {
    if (error instanceof BookingError) {
      return false;
    }
    throw error;
  }
}

/**
 * GET /api/bookings/available-trips?shipmentRequestId=<uuid>
 */
export async function listAvailableTripsForShipment(userId, shipmentRequestId) {
  assertValidBookingUuid(shipmentRequestId, "shipmentRequestId");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const shipmentRes = await pool.query(
    `SELECT *
     FROM shipment_requests
     WHERE id = $1 AND requester_company_id = $2
     LIMIT 1`,
    [shipmentRequestId, company.id]
  );

  if (shipmentRes.rowCount === 0) {
    throw new BookingError("Shipment request not found", {
      statusCode: 404,
      code: "SHIPMENT_NOT_FOUND",
    });
  }

  const shipment = shipmentRes.rows[0];
  if (shipment.status !== "open") {
    throw new BookingError(
      `Shipment request must have status 'open' to search trips (current: '${shipment.status}')`,
      {
        statusCode: 409,
        code: "SHIPMENT_NOT_OPEN",
      }
    );
  }

  const tripsRes = await pool.query(
    `WITH trip_allocations AS (
       SELECT
         b.trip_id,
         COALESCE(SUM(b.allocated_weight_kg), 0)::numeric(12, 2) AS allocated_weight_kg,
         COALESCE(SUM(b.allocated_volume_m3), 0)::numeric(12, 3) AS allocated_volume_m3
       FROM bookings b
       WHERE b.status IN ('confirmed', 'in_progress', 'completed')
       GROUP BY b.trip_id
     )
     SELECT
       t.*,
       c.id AS provider_company_id,
       c.name AS provider_company_name,
       c.industry_category AS provider_industry_category,
       c.verification_status AS provider_verification_status,
       v.plate_number AS vehicle_plate_number,
       v.vehicle_type,
       v.max_weight_kg AS vehicle_max_weight_kg,
       v.max_volume_m3 AS vehicle_max_volume_m3,
       v.inspection_status AS vehicle_inspection_status,
       dp.company_id AS driver_company_id,
       du.is_active AS driver_is_active,
       COALESCE(ta.allocated_weight_kg, 0) AS allocated_weight_kg,
       COALESCE(ta.allocated_volume_m3, 0) AS allocated_volume_m3,
       EXISTS (
         SELECT 1
         FROM bookings pb
         WHERE pb.shipment_request_id = $1
           AND pb.trip_id = t.id
           AND pb.status = 'pending'
       ) AS already_requested_pending
     FROM trips t
     INNER JOIN companies c ON c.id = t.company_id
     INNER JOIN vehicles v ON v.id = t.vehicle_id
     INNER JOIN driver_profiles dp ON dp.user_id = t.driver_user_id AND dp.company_id = t.company_id
     INNER JOIN users du ON du.id = dp.user_id AND du.is_active = TRUE
     LEFT JOIN trip_allocations ta ON ta.trip_id = t.id
     WHERE t.status = 'scheduled'
       AND t.driver_user_id IS NOT NULL
       AND t.company_id <> $2
       AND c.verification_status = 'verified'
       AND t.planned_departure_at > NOW()
       AND LOWER(regexp_replace(btrim(t.origin_location), '\\s+', ' ', 'g')) = $3
       AND LOWER(regexp_replace(btrim(t.destination_location), '\\s+', ' ', 'g')) = $4
       AND t.planned_departure_at >= $5::timestamptz
       AND t.planned_arrival_at <= $6::timestamptz
       AND (
         $7::text IS NULL
         OR btrim($7::text) = ''
         OR LOWER(regexp_replace(btrim(v.vehicle_type), '\\s+', ' ', 'g')) = LOWER(regexp_replace(btrim($7::text), '\\s+', ' ', 'g'))
       )
       AND (t.offered_weight_kg - COALESCE(ta.allocated_weight_kg, 0)) >= $8::numeric
       AND (t.offered_volume_m3 - COALESCE(ta.allocated_volume_m3, 0)) >= $9::numeric
     ORDER BY t.planned_departure_at ASC, t.created_at DESC`,
    [
      shipment.id,
      company.id,
      normalizeLocationText(shipment.origin_location),
      normalizeLocationText(shipment.destination_location),
      shipment.pickup_scheduled_at,
      shipment.delivery_deadline_at,
      shipment.required_vehicle_type || null,
      Number(shipment.weight_kg),
      Number(shipment.volume_m3),
    ]
  );

  return {
    shipment: {
      id: shipment.id,
      origin_location: shipment.origin_location,
      destination_location: shipment.destination_location,
      pickup_scheduled_at: shipment.pickup_scheduled_at,
      delivery_deadline_at: shipment.delivery_deadline_at,
      cargo_type: shipment.cargo_type,
      weight_kg: Number(shipment.weight_kg),
      volume_m3: Number(shipment.volume_m3),
      required_vehicle_type: shipment.required_vehicle_type,
      status: shipment.status,
    },
    available_trips: tripsRes.rows.map(serializeAvailableTrip),
  };
}

/**
 * POST /api/bookings
 */
export async function createBookingRequest(userId, payload = {}) {
  if (!payload || typeof payload !== "object") {
    throw new BookingError("Request body must be a JSON object", {
      statusCode: 400,
      code: "INVALID_PAYLOAD",
    });
  }

  if (
    "status" in payload ||
    "provider_company_id" in payload ||
    "requester_company_id" in payload ||
    "allocated_weight_kg" in payload ||
    "allocated_volume_m3" in payload
  ) {
    throw new BookingError(
      "Protected booking fields cannot be specified directly",
      {
        statusCode: 403,
        code: "PROTECTED_FIELD_RESTRICTED",
      }
    );
  }

  const shipmentRequestId = payload.shipmentRequestId;
  const tripId = payload.tripId;
  assertValidBookingUuid(shipmentRequestId, "shipmentRequestId");
  assertValidBookingUuid(tripId, "tripId");

  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Urutan lock konsisten: trips -> shipment_requests
    const tripRes = await client.query(
      `SELECT
         t.*,
         c.verification_status AS provider_verification_status,
         c.name AS provider_company_name,
         v.vehicle_type,
         dp.company_id AS driver_company_id,
         du.is_active AS driver_is_active
       FROM trips t
       INNER JOIN companies c ON c.id = t.company_id
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       LEFT JOIN users du ON du.id = dp.user_id
       WHERE t.id = $1
       FOR UPDATE OF t`,
      [tripId]
    );

    if (tripRes.rowCount === 0) {
      throw new BookingError("Trip not found", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }
    const trip = tripRes.rows[0];

    const shipmentRes = await client.query(
      `SELECT *
       FROM shipment_requests
       WHERE id = $1 AND requester_company_id = $2
       FOR UPDATE`,
      [shipmentRequestId, company.id]
    );

    if (shipmentRes.rowCount === 0) {
      throw new BookingError("Shipment request not found", {
        statusCode: 404,
        code: "SHIPMENT_NOT_FOUND",
      });
    }
    const shipment = shipmentRes.rows[0];

    if (shipment.status !== "open") {
      throw new BookingError(
        `Shipment request must be 'open' to request a booking (current: '${shipment.status}')`,
        {
          statusCode: 409,
          code: "SHIPMENT_NOT_OPEN",
        }
      );
    }

    const activeBookingCheck = await client.query(
      `SELECT 1
       FROM bookings
       WHERE shipment_request_id = $1
         AND status IN ('confirmed', 'in_progress', 'completed')
       LIMIT 1`,
      [shipmentRequestId]
    );
    if (activeBookingCheck.rowCount > 0) {
      throw new BookingError(
        "Shipment request already has an active booking",
        {
          statusCode: 409,
          code: "SHIPMENT_ALREADY_BOOKED",
        }
      );
    }

    const duplicatePendingRes = await client.query(
      `SELECT id
       FROM bookings
       WHERE shipment_request_id = $1
         AND trip_id = $2
         AND status = 'pending'
       LIMIT 1`,
      [shipmentRequestId, tripId]
    );
    if (duplicatePendingRes.rowCount > 0) {
      throw new BookingError(
        "A pending booking request already exists for this shipment and trip",
        {
          statusCode: 409,
          code: "DUPLICATE_PENDING_BOOKING",
        }
      );
    }

    const allocRes = await client.query(
      `SELECT
         COALESCE(SUM(allocated_weight_kg), 0)::numeric(12, 2) AS allocated_weight_kg,
         COALESCE(SUM(allocated_volume_m3), 0)::numeric(12, 3) AS allocated_volume_m3
       FROM bookings
       WHERE trip_id = $1
         AND status IN ('confirmed', 'in_progress', 'completed')`,
      [tripId]
    );

    assertTripMatchesShipmentCriteria(trip, shipment, allocRes.rows[0]);

    const insertRes = await client.query(
      `INSERT INTO bookings (
         shipment_request_id,
         trip_id,
         provider_company_id,
         requester_company_id,
         allocated_weight_kg,
         allocated_volume_m3,
         agreed_price_idr,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, NULL, 'pending')
       RETURNING *`,
      [
        shipment.id,
        trip.id,
        trip.company_id,
        company.id,
        shipment.weight_kg,
        shipment.volume_m3,
      ]
    );
    const createdBooking = insertRes.rows[0];

    await insertCompanyNotifications(client, trip.company_id, {
      notificationType: "booking_requested",
      title: "Permintaan Booking Baru",
      message: `${company.name} mengajukan booking (${Number(shipment.weight_kg)} kg · ${Number(shipment.volume_m3)} m³) untuk trip ${trip.origin_location} → ${trip.destination_location}.`,
      metadata: {
        booking_id: createdBooking.id,
        trip_id: trip.id,
        shipment_request_id: shipment.id,
        requester_company_id: company.id,
      },
    });

    await client.query("COMMIT");

    const detail = await getCompanyBookingById(userId, createdBooking.id);
    return detail.booking;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * GET /api/bookings
 * Mendukung query role ('all' | 'incoming' | 'outgoing' | 'provider' | 'requester') dan status.
 */
export async function listCompanyBookings(userId, filters = {}) {
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const conditions = [];
  const params = [company.id];

  const roleFilter =
    typeof filters.role === "string" ? filters.role.trim().toLowerCase() : "all";

  if (roleFilter === "incoming" || roleFilter === "provider") {
    conditions.push("b.provider_company_id = $1");
  } else if (roleFilter === "outgoing" || roleFilter === "requester") {
    conditions.push("b.requester_company_id = $1");
  } else {
    conditions.push(
      "(b.provider_company_id = $1 OR b.requester_company_id = $1)"
    );
  }

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_BOOKING_STATUSES.includes(statusFilter)) {
      throw new BookingError("Invalid booking status filter", {
        statusCode: 400,
        code: "INVALID_BOOKING_STATUS",
      });
    }
    params.push(statusFilter);
    conditions.push(`b.status = $${params.length}`);
  }

  const whereClause = conditions.join(" AND ");

  const [listRes, summaryRes] = await Promise.all([
    pool.query(
      `SELECT
         b.*,
         pc.name AS provider_company_name,
         pc.verification_status AS provider_verification_status,
         rc.name AS requester_company_name,
         rc.verification_status AS requester_verification_status,
         sr.origin_location AS shipment_origin_location,
         sr.destination_location AS shipment_destination_location,
         sr.pickup_scheduled_at AS shipment_pickup_scheduled_at,
         sr.delivery_deadline_at AS shipment_delivery_deadline_at,
         sr.cargo_type AS shipment_cargo_type,
         sr.weight_kg AS shipment_weight_kg,
         sr.volume_m3 AS shipment_volume_m3,
         sr.required_vehicle_type AS shipment_required_vehicle_type,
         sr.status AS shipment_status,
         sr.notes AS shipment_notes,
         t.origin_location AS trip_origin_location,
         t.destination_location AS trip_destination_location,
         t.planned_departure_at AS trip_planned_departure_at,
         t.planned_arrival_at AS trip_planned_arrival_at,
         t.actual_departure_at AS trip_actual_departure_at,
         t.actual_arrival_at AS trip_actual_arrival_at,
         t.offered_weight_kg AS trip_offered_weight_kg,
         t.offered_volume_m3 AS trip_offered_volume_m3,
         t.status AS trip_status,
         t.driver_user_id AS trip_driver_user_id,
         v.vehicle_type AS trip_vehicle_type,
         v.plate_number AS trip_plate_number,
         dp.full_name AS driver_full_name,
         dp.phone_number AS driver_phone_number,
         du.email AS driver_email
       FROM bookings b
       INNER JOIN companies pc ON pc.id = b.provider_company_id
       INNER JOIN companies rc ON rc.id = b.requester_company_id
       INNER JOIN shipment_requests sr ON sr.id = b.shipment_request_id
       INNER JOIN trips t ON t.id = b.trip_id
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       LEFT JOIN users du ON du.id = dp.user_id
       WHERE ${whereClause}
       ORDER BY
         CASE WHEN b.status = 'pending' THEN 0 ELSE 1 END,
         b.created_at DESC`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE provider_company_id = $1)::int AS incoming_total,
         COUNT(*) FILTER (WHERE provider_company_id = $1 AND status = 'pending')::int AS incoming_pending,
         COUNT(*) FILTER (WHERE requester_company_id = $1)::int AS outgoing_total,
         COUNT(*) FILTER (WHERE requester_company_id = $1 AND status = 'pending')::int AS outgoing_pending,
         COUNT(*) FILTER (WHERE (provider_company_id = $1 OR requester_company_id = $1) AND status = 'confirmed')::int AS confirmed,
         COUNT(*) FILTER (WHERE (provider_company_id = $1 OR requester_company_id = $1) AND status = 'in_progress')::int AS in_progress,
         COUNT(*) FILTER (WHERE (provider_company_id = $1 OR requester_company_id = $1) AND status = 'completed')::int AS completed
       FROM bookings`,
      [company.id]
    ),
  ]);

  return {
    company: {
      id: company.id,
      name: company.name,
      verification_status: company.verification_status,
    },
    summary: summaryRes.rows[0],
    bookings: listRes.rows.map((row) => serializeBooking(row, company.id)),
  };
}

/**
 * GET /api/bookings/:id
 */
export async function getCompanyBookingById(userId, bookingId) {
  assertValidBookingUuid(bookingId, "booking ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const res = await pool.query(
    `SELECT
       b.*,
       pc.name AS provider_company_name,
       pc.verification_status AS provider_verification_status,
       rc.name AS requester_company_name,
       rc.verification_status AS requester_verification_status,
       sr.origin_location AS shipment_origin_location,
       sr.destination_location AS shipment_destination_location,
       sr.pickup_scheduled_at AS shipment_pickup_scheduled_at,
       sr.delivery_deadline_at AS shipment_delivery_deadline_at,
       sr.cargo_type AS shipment_cargo_type,
       sr.weight_kg AS shipment_weight_kg,
       sr.volume_m3 AS shipment_volume_m3,
       sr.required_vehicle_type AS shipment_required_vehicle_type,
       sr.status AS shipment_status,
       sr.notes AS shipment_notes,
       t.origin_location AS trip_origin_location,
       t.destination_location AS trip_destination_location,
       t.planned_departure_at AS trip_planned_departure_at,
       t.planned_arrival_at AS trip_planned_arrival_at,
       t.actual_departure_at AS trip_actual_departure_at,
       t.actual_arrival_at AS trip_actual_arrival_at,
       t.offered_weight_kg AS trip_offered_weight_kg,
       t.offered_volume_m3 AS trip_offered_volume_m3,
       t.status AS trip_status,
       t.driver_user_id AS trip_driver_user_id,
       v.vehicle_type AS trip_vehicle_type,
       v.plate_number AS trip_plate_number,
       dp.full_name AS driver_full_name,
       dp.phone_number AS driver_phone_number,
       du.email AS driver_email
     FROM bookings b
     INNER JOIN companies pc ON pc.id = b.provider_company_id
     INNER JOIN companies rc ON rc.id = b.requester_company_id
     INNER JOIN shipment_requests sr ON sr.id = b.shipment_request_id
     INNER JOIN trips t ON t.id = b.trip_id
     INNER JOIN vehicles v ON v.id = t.vehicle_id
     LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
     LEFT JOIN users du ON du.id = dp.user_id
     WHERE b.id = $1
       AND (b.provider_company_id = $2 OR b.requester_company_id = $2)
     LIMIT 1`,
    [bookingId, company.id]
  );

  if (res.rowCount === 0) {
    throw new BookingError("Booking not found", {
      statusCode: 404,
      code: "BOOKING_NOT_FOUND",
    });
  }

  const row = res.rows[0];
  let tripReports = [];
  if (canShareDriverContact(row, company.id)) {
    const reportsRes = await pool.query(
      `SELECT
         tr.id,
         tr.trip_id,
         tr.report_type,
         tr.reported_location,
         tr.description,
         tr.photo_url,
         tr.reported_at,
         dp.full_name AS driver_full_name
       FROM trip_reports tr
       LEFT JOIN driver_profiles dp ON dp.user_id = tr.driver_user_id
       WHERE tr.trip_id = $1
       ORDER BY tr.reported_at ASC`,
      [row.trip_id]
    );
    tripReports = reportsRes.rows.map(serializeBookingTripReport);
  }

  return {
    booking: serializeBooking(row, company.id, tripReports),
  };
}

/**
 * PATCH /api/bookings/:id/accept
 */
export async function acceptCompanyBooking(userId, bookingId) {
  assertValidBookingUuid(bookingId, "booking ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lookup awal untuk mengetahui trip_id & shipment_request_id agar urutan lock selalu trips -> shipment_requests -> bookings
    const lookupRes = await client.query(
      `SELECT id, trip_id, shipment_request_id, provider_company_id, requester_company_id
       FROM bookings
       WHERE id = $1`,
      [bookingId]
    );

    if (
      lookupRes.rowCount === 0 ||
      lookupRes.rows[0].provider_company_id !== company.id
    ) {
      throw new BookingError("Booking not found", {
        statusCode: 404,
        code: "BOOKING_NOT_FOUND",
      });
    }

    const { trip_id: tripId, shipment_request_id: shipmentRequestId } =
      lookupRes.rows[0];

    const tripRes = await client.query(
      `SELECT
         t.*,
         c.verification_status AS provider_verification_status,
         c.name AS provider_company_name,
         v.vehicle_type,
         dp.company_id AS driver_company_id,
         du.is_active AS driver_is_active
       FROM trips t
       INNER JOIN companies c ON c.id = t.company_id
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       LEFT JOIN users du ON du.id = dp.user_id
       WHERE t.id = $1
       FOR UPDATE OF t`,
      [tripId]
    );
    const trip = tripRes.rows[0];

    const shipmentRes = await client.query(
      `SELECT *
       FROM shipment_requests
       WHERE id = $1
       FOR UPDATE`,
      [shipmentRequestId]
    );
    const shipment = shipmentRes.rows[0];

    const bookingRes = await client.query(
      `SELECT *
       FROM bookings
       WHERE id = $1 AND provider_company_id = $2
       FOR UPDATE`,
      [bookingId, company.id]
    );
    const booking = bookingRes.rows[0];

    if (booking.status !== "pending") {
      throw new BookingError(
        `Only pending bookings can be accepted (current: '${booking.status}')`,
        {
          statusCode: 409,
          code: "BOOKING_NOT_PENDING",
        }
      );
    }

    if (shipment.status !== "open") {
      throw new BookingError(
        `Shipment request is no longer open (current: '${shipment.status}')`,
        {
          statusCode: 409,
          code: "SHIPMENT_NOT_OPEN",
        }
      );
    }

    // Pastikan belum ada booking aktif lain untuk shipment ini
    const activeShipmentBookingRes = await client.query(
      `SELECT id
       FROM bookings
       WHERE shipment_request_id = $1
         AND id <> $2
         AND status IN ('confirmed', 'in_progress', 'completed')
       LIMIT 1`,
      [shipmentRequestId, bookingId]
    );
    if (activeShipmentBookingRes.rowCount > 0) {
      throw new BookingError(
        "Shipment request already has another active booking",
        {
          statusCode: 409,
          code: "SHIPMENT_ALREADY_BOOKED",
        }
      );
    }

    const allocRes = await client.query(
      `SELECT
         COALESCE(SUM(allocated_weight_kg), 0)::numeric(12, 2) AS allocated_weight_kg,
         COALESCE(SUM(allocated_volume_m3), 0)::numeric(12, 3) AS allocated_volume_m3
       FROM bookings
       WHERE trip_id = $1
         AND status IN ('confirmed', 'in_progress', 'completed')`,
      [tripId]
    );

    assertTripMatchesShipmentCriteria(trip, shipment, allocRes.rows[0]);

    const remainingWeight =
      Number(trip.offered_weight_kg) - Number(allocRes.rows[0].allocated_weight_kg || 0);
    const remainingVolume =
      Number(trip.offered_volume_m3) - Number(allocRes.rows[0].allocated_volume_m3 || 0);
    if (
      remainingWeight < Number(booking.allocated_weight_kg) ||
      remainingVolume < Number(booking.allocated_volume_m3)
    ) {
      throw new BookingError(
        "Trip remaining capacity is insufficient to accept this booking",
        {
          statusCode: 409,
          code: "INSUFFICIENT_TRIP_CAPACITY",
        }
      );
    }

    await client.query(
      `UPDATE bookings
       SET status = 'confirmed',
           agreed_at = NOW()
       WHERE id = $1`,
      [bookingId]
    );

    await client.query(
      `UPDATE shipment_requests
       SET status = 'matched'
       WHERE id = $1`,
      [shipmentRequestId]
    );

    // Batalkan booking pending lain pada shipment yang sama
    const autoCancelledRes = await client.query(
      `UPDATE bookings
       SET status = 'cancelled'
       WHERE shipment_request_id = $1
         AND id <> $2
         AND status = 'pending'
       RETURNING id, provider_company_id, trip_id`,
      [shipmentRequestId, bookingId]
    );

    // Notifikasi ke requester bahwa booking diterima
    await insertCompanyNotifications(client, booking.requester_company_id, {
      notificationType: "booking_accepted",
      title: "Booking Diterima",
      message: `${company.name} menerima permintaan booking Anda untuk rute ${trip.origin_location} → ${trip.destination_location}.`,
      metadata: {
        booking_id: booking.id,
        trip_id: trip.id,
        shipment_request_id: shipment.id,
        provider_company_id: company.id,
      },
    });

    // Notifikasi ke provider lain yang booking pending-nya otomatis dibatalkan
    for (const cancelledOther of autoCancelledRes.rows) {
      await insertCompanyNotifications(
        client,
        cancelledOther.provider_company_id,
        {
          notificationType: "booking_auto_cancelled",
          title: "Permintaan Booking Dibatalkan Otomatis",
          message: `Permintaan booking untuk shipment rute ${shipment.origin_location} → ${shipment.destination_location} dibatalkan otomatis karena shipment telah dikonfirmasi ke penyedia lain.`,
          metadata: {
            booking_id: cancelledOther.id,
            trip_id: cancelledOther.trip_id,
            shipment_request_id: shipment.id,
          },
        }
      );
    }

    await client.query("COMMIT");

    const detail = await getCompanyBookingById(userId, bookingId);
    return detail.booking;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * PATCH /api/bookings/:id/reject
 */
export async function rejectCompanyBooking(userId, bookingId) {
  assertValidBookingUuid(bookingId, "booking ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const bookingRes = await client.query(
      `SELECT
         b.*,
         t.origin_location AS trip_origin_location,
         t.destination_location AS trip_destination_location
       FROM bookings b
       INNER JOIN trips t ON t.id = b.trip_id
       WHERE b.id = $1 AND b.provider_company_id = $2
       FOR UPDATE OF b`,
      [bookingId, company.id]
    );

    if (bookingRes.rowCount === 0) {
      throw new BookingError("Booking not found", {
        statusCode: 404,
        code: "BOOKING_NOT_FOUND",
      });
    }

    const booking = bookingRes.rows[0];
    if (booking.status !== "pending") {
      throw new BookingError(
        `Only pending bookings can be rejected (current: '${booking.status}')`,
        {
          statusCode: 409,
          code: "BOOKING_NOT_PENDING",
        }
      );
    }

    await client.query(
      `UPDATE bookings
       SET status = 'rejected'
       WHERE id = $1`,
      [bookingId]
    );

    await insertCompanyNotifications(client, booking.requester_company_id, {
      notificationType: "booking_rejected",
      title: "Booking Ditolak",
      message: `${company.name} menolak permintaan booking untuk rute ${booking.trip_origin_location} → ${booking.trip_destination_location}.`,
      metadata: {
        booking_id: booking.id,
        trip_id: booking.trip_id,
        shipment_request_id: booking.shipment_request_id,
        provider_company_id: company.id,
      },
    });

    await client.query("COMMIT");

    const detail = await getCompanyBookingById(userId, bookingId);
    return detail.booking;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * PATCH /api/bookings/:id/cancel
 */
export async function cancelCompanyBooking(userId, bookingId) {
  assertValidBookingUuid(bookingId, "booking ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const lookupRes = await client.query(
      `SELECT id, trip_id, shipment_request_id, provider_company_id, requester_company_id
       FROM bookings
       WHERE id = $1`,
      [bookingId]
    );

    if (lookupRes.rowCount === 0) {
      throw new BookingError("Booking not found", {
        statusCode: 404,
        code: "BOOKING_NOT_FOUND",
      });
    }

    const lookup = lookupRes.rows[0];
    const isProvider = lookup.provider_company_id === company.id;
    const isRequester = lookup.requester_company_id === company.id;
    if (!isProvider && !isRequester) {
      throw new BookingError("Booking not found", {
        statusCode: 404,
        code: "BOOKING_NOT_FOUND",
      });
    }

    // Lock konsisten: trips -> shipment_requests -> bookings
    const tripRes = await client.query(
      `SELECT id, status, origin_location, destination_location
       FROM trips
       WHERE id = $1
       FOR UPDATE`,
      [lookup.trip_id]
    );
    const trip = tripRes.rows[0];

    const shipmentRes = await client.query(
      `SELECT id, status
       FROM shipment_requests
       WHERE id = $1
       FOR UPDATE`,
      [lookup.shipment_request_id]
    );
    const shipment = shipmentRes.rows[0];

    const bookingRes = await client.query(
      `SELECT *
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];

    if (booking.status === "pending") {
      if (!isRequester) {
        throw new BookingError(
          "Only the requester company can cancel a pending booking (provider should reject it instead)",
          {
            statusCode: 403,
            code: "ONLY_REQUESTER_CAN_CANCEL_PENDING",
          }
        );
      }
    } else if (booking.status === "confirmed") {
      if (trip.status === "in_transit" || trip.status === "completed") {
        throw new BookingError(
          `Confirmed booking cannot be cancelled once trip is '${trip.status}'`,
          {
            statusCode: 409,
            code: "BOOKING_CANNOT_BE_CANCELLED",
          }
        );
      }

      if (shipment.status === "matched") {
        await client.query(
          `UPDATE shipment_requests
           SET status = 'open'
           WHERE id = $1`,
          [shipment.id]
        );
      }
    } else {
      throw new BookingError(
        `Bookings with status '${booking.status}' cannot be cancelled`,
        {
          statusCode: 409,
          code: "BOOKING_CANNOT_BE_CANCELLED",
        }
      );
    }

    await client.query(
      `UPDATE bookings
       SET status = 'cancelled'
       WHERE id = $1`,
      [bookingId]
    );

    const counterpartyCompanyId = isRequester
      ? booking.provider_company_id
      : booking.requester_company_id;

    await insertCompanyNotifications(client, counterpartyCompanyId, {
      notificationType: "booking_cancelled",
      title: "Booking Dibatalkan",
      message: `${company.name} membatalkan booking pada rute ${trip.origin_location} → ${trip.destination_location}.`,
      metadata: {
        booking_id: booking.id,
        trip_id: trip.id,
        shipment_request_id: shipment.id,
        cancelled_by_company_id: company.id,
      },
    });

    await client.query("COMMIT");

    const detail = await getCompanyBookingById(userId, bookingId);
    return detail.booking;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
