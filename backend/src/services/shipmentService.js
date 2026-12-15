import { getDatabasePool } from "../config/database.js";
import {
  ACTIVE_BOOKING_STATUSES,
  isTripCompatibleForShipment,
} from "./bookingService.js";
import { getCompanyProfileByUserId } from "./companyService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ALLOWED_SHIPMENT_STATUSES = [
  "draft",
  "open",
  "matched",
  "in_transit",
  "completed",
  "cancelled",
];

/**
 * Custom error untuk proses Shipment Management.
 */
export class ShipmentError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "SHIPMENT_ERROR", details = null } = {}
  ) {
    super(message);
    this.name = "ShipmentError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function assertValidShipmentUuid(id, label = "shipment ID") {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new ShipmentError(`Invalid ${label} format`, {
      statusCode: 400,
      code: "INVALID_UUID",
    });
  }
}

export function serializeShipment(row) {
  return {
    id: row.id,
    requester_company_id: row.requester_company_id,
    origin_location: row.origin_location,
    destination_location: row.destination_location,
    pickup_scheduled_at: row.pickup_scheduled_at,
    delivery_deadline_at: row.delivery_deadline_at,
    cargo_type: row.cargo_type,
    weight_kg: Number(row.weight_kg),
    volume_m3: Number(row.volume_m3),
    required_vehicle_type: row.required_vehicle_type,
    status: row.status,
    notes: row.notes,
    has_active_booking:
      row.has_active_booking !== undefined
        ? Boolean(row.has_active_booking)
        : undefined,
    approved_booking_id:
      row.approved_booking_id !== undefined
        ? row.approved_booking_id || null
        : undefined,
    interested_providers_count:
      row.interested_providers_count !== undefined
        ? Number(row.interested_providers_count)
        : undefined,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function resolveCompanyForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new ShipmentError(
      "Company profile must be completed before managing shipments",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }
  return profile.company;
}

function validateRequiredString(value, fieldLabel, maxLength, code) {
  if (typeof value !== "string") {
    throw new ShipmentError(`${fieldLabel} is required`, {
      statusCode: 400,
      code,
    });
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new ShipmentError(
      `${fieldLabel} must be between 1 and ${maxLength} characters`,
      { statusCode: 400, code }
    );
  }

  return trimmed;
}

function validateOptionalString(value, fieldLabel, maxLength, code) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new ShipmentError(`${fieldLabel} must be a string`, {
      statusCode: 400,
      code,
    });
  }

  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new ShipmentError(
      `${fieldLabel} must not exceed ${maxLength} characters`,
      { statusCode: 400, code }
    );
  }

  return trimmed;
}

function parsePositiveNumber(value, fieldLabel, code) {
  const num = Number(value);
  if (value === "" || value === null || value === undefined || !Number.isFinite(num) || num <= 0) {
    throw new ShipmentError(`${fieldLabel} must be greater than 0`, {
      statusCode: 400,
      code,
    });
  }
  return num;
}

function parseTimestamp(value, fieldLabel, code) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new ShipmentError(`${fieldLabel} is not a valid date/time`, {
        statusCode: 400,
        code,
      });
    }
    return value;
  }

  if (typeof value !== "string" || !value.trim()) {
    throw new ShipmentError(`${fieldLabel} is required`, {
      statusCode: 400,
      code,
    });
  }

  const parsed = new Date(value.trim());
  if (Number.isNaN(parsed.getTime())) {
    throw new ShipmentError(`${fieldLabel} is not a valid date/time`, {
      statusCode: 400,
      code,
    });
  }

  return parsed;
}

function assertNoProtectedShipmentFields(payload) {
  if (!payload || typeof payload !== "object") {
    throw new ShipmentError("Request body must be a JSON object", {
      statusCode: 400,
      code: "INVALID_PAYLOAD",
    });
  }

  if ("requester_company_id" in payload || "company_id" in payload) {
    throw new ShipmentError(
      "Shipment requester company cannot be modified from request payload",
      {
        statusCode: 403,
        code: "PROTECTED_FIELD_RESTRICTED",
      }
    );
  }

  if ("status" in payload) {
    throw new ShipmentError(
      "Shipment status cannot be set directly from this endpoint",
      {
        statusCode: 403,
        code: "PROTECTED_FIELD_RESTRICTED",
      }
    );
  }
}

/**
 * Menampilkan seluruh shipment request milik perusahaan yang sedang login.
 */
export async function listCompanyShipments(userId, filters = {}) {
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const conditions = ["sr.requester_company_id = $1"];
  const params = [company.id];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_SHIPMENT_STATUSES.includes(statusFilter)) {
      throw new ShipmentError("Invalid shipment status filter", {
        statusCode: 400,
        code: "INVALID_SHIPMENT_STATUS",
      });
    }
    params.push(statusFilter);
    conditions.push(`sr.status = $${params.length}`);
  }

  if (typeof filters.search === "string" && filters.search.trim().length > 0) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(
      `(sr.origin_location ILIKE $${params.length} OR sr.destination_location ILIKE $${params.length})`
    );
  }

  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(filters.limit, 10) || 20)
  );
  const offset = (page - 1) * limit;

  const whereClause = conditions.join(" AND ");
  const listParams = [...params, limit, offset];

  const [listRes, countRes, summaryRes] = await Promise.all([
    pool.query(
      `SELECT
         sr.*,
         EXISTS (
           SELECT 1
           FROM bookings b
           WHERE b.shipment_request_id = sr.id
             AND b.status IN ('pending', 'confirmed', 'in_progress', 'completed')
         ) AS has_active_booking,
         CASE
           WHEN sr.status = 'open' THEN (
             SELECT COUNT(DISTINCT t.company_id)::int
             FROM ai_recommendations ar
             INNER JOIN trips t ON t.id = ar.trip_id
             INNER JOIN companies pc ON pc.id = t.company_id
             WHERE ar.shipment_request_id = sr.id
               AND ar.status = 'accepted'
               AND t.company_id <> sr.requester_company_id
               AND pc.verification_status = 'verified'
           )
           ELSE 0
         END AS interested_providers_count
       FROM shipment_requests sr
       WHERE ${whereClause}
       ORDER BY sr.created_at DESC, sr.pickup_scheduled_at ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total_items
       FROM shipment_requests sr
       WHERE ${whereClause}`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
         COUNT(*) FILTER (WHERE status = 'open')::int AS open,
         COUNT(*) FILTER (WHERE status = 'matched')::int AS matched,
         COUNT(*) FILTER (WHERE status = 'in_transit')::int AS in_transit,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
       FROM shipment_requests
       WHERE requester_company_id = $1`,
      [company.id]
    ),
  ]);

  const totalItems = countRes.rows[0].total_items;

  return {
    company: {
      id: company.id,
      name: company.name,
      verification_status: company.verification_status,
    },
    summary: summaryRes.rows[0],
    pagination: {
      page,
      limit,
      total_items: totalItems,
      total_pages: Math.max(1, Math.ceil(totalItems / limit)),
    },
    shipments: listRes.rows.map(serializeShipment),
  };
}

/**
 * Mengambil detail satu shipment request milik perusahaan yang sedang login.
 */
export async function getCompanyShipmentById(userId, shipmentId) {
  assertValidShipmentUuid(shipmentId, "shipment ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const res = await pool.query(
    `SELECT
       sr.*,
       EXISTS (
         SELECT 1
         FROM bookings b
         WHERE b.shipment_request_id = sr.id
           AND b.status IN ('pending', 'confirmed', 'in_progress', 'completed')
       ) AS has_active_booking,
       (
         SELECT b.id
         FROM bookings b
         WHERE b.shipment_request_id = sr.id
           AND b.requester_company_id = sr.requester_company_id
           AND b.status IN ('confirmed', 'in_progress', 'completed')
         ORDER BY b.agreed_at DESC NULLS LAST, b.created_at DESC
         LIMIT 1
       ) AS approved_booking_id,
       CASE
         WHEN sr.status = 'open' THEN (
           SELECT COUNT(DISTINCT t.company_id)::int
           FROM ai_recommendations ar
           INNER JOIN trips t ON t.id = ar.trip_id
           INNER JOIN companies pc ON pc.id = t.company_id
           WHERE ar.shipment_request_id = sr.id
             AND ar.status = 'accepted'
             AND t.company_id <> sr.requester_company_id
             AND pc.verification_status = 'verified'
         )
         ELSE 0
       END AS interested_providers_count
     FROM shipment_requests sr
     WHERE sr.id = $1 AND sr.requester_company_id = $2
     LIMIT 1`,
    [shipmentId, company.id]
  );

  if (res.rowCount === 0) {
    throw new ShipmentError("Shipment request not found", {
      statusCode: 404,
      code: "SHIPMENT_NOT_FOUND",
    });
  }

  const shipmentRow = res.rows[0];
  let interestedOffers = [];

  if (shipmentRow.status === "open") {
    const offersRes = await pool.query(
      `SELECT
         ar.id AS recommendation_id,
         ar.generated_at,
         pc.id AS provider_company_id,
         pc.name AS provider_company_name,
         pc.verification_status AS provider_verification_status,
         t1.id AS first_trip_id,
         t1.origin_location AS first_trip_origin_location,
         t1.destination_location AS first_trip_destination_location,
         t1.status AS first_trip_status,
         t1.planned_departure_at AS first_trip_planned_departure_at,
         t1.planned_arrival_at AS first_trip_planned_arrival_at
       FROM ai_recommendations ar
       INNER JOIN trips t1 ON t1.id = ar.trip_id
       INNER JOIN companies pc ON pc.id = t1.company_id
       WHERE ar.shipment_request_id = $1
         AND ar.status = 'accepted'
         AND t1.company_id <> $2
         AND pc.verification_status = 'verified'
       ORDER BY ar.generated_at DESC, ar.id DESC`,
      [shipmentRow.id, shipmentRow.requester_company_id]
    );

    if (offersRes.rowCount > 0) {
      const providerCompanyIds = [
        ...new Set(offersRes.rows.map((row) => row.provider_company_id)),
      ];

      const returnTripsRes = await pool.query(
        `WITH trip_allocations AS (
           SELECT
             b.trip_id,
             COALESCE(SUM(b.allocated_weight_kg), 0) AS allocated_weight_kg,
             COALESCE(SUM(b.allocated_volume_m3), 0) AS allocated_volume_m3
           FROM bookings b
           WHERE b.status = ANY($2::text[])
           GROUP BY b.trip_id
         )
         SELECT
           t2.id,
           t2.company_id,
           t2.driver_user_id,
           c.verification_status AS provider_verification_status,
           t2.origin_location,
           t2.destination_location,
           t2.planned_departure_at,
           t2.planned_arrival_at,
           t2.offered_weight_kg,
           t2.offered_volume_m3,
           t2.status,
           v.id AS vehicle_id,
           v.plate_number,
           v.vehicle_type,
           dp.company_id AS driver_company_id,
           du.is_active AS driver_is_active,
           COALESCE(ta.allocated_weight_kg, 0) AS allocated_weight_kg,
           COALESCE(ta.allocated_volume_m3, 0) AS allocated_volume_m3
         FROM trips t2
         INNER JOIN companies c ON c.id = t2.company_id
         INNER JOIN vehicles v ON v.id = t2.vehicle_id
         LEFT JOIN driver_profiles dp ON dp.user_id = t2.driver_user_id
         LEFT JOIN users du ON du.id = dp.user_id
         LEFT JOIN trip_allocations ta ON ta.trip_id = t2.id
         WHERE t2.company_id = ANY($1::uuid[])
           AND t2.status = 'scheduled'
           AND t2.driver_user_id IS NOT NULL
         ORDER BY t2.planned_departure_at ASC, t2.created_at DESC`,
        [providerCompanyIds, ACTIVE_BOOKING_STATUSES]
      );

      const compatibleTripsByCompany = new Map();
      for (const t2Row of returnTripsRes.rows) {
        const allocated = {
          allocated_weight_kg: t2Row.allocated_weight_kg,
          allocated_volume_m3: t2Row.allocated_volume_m3,
        };
        if (!isTripCompatibleForShipment(t2Row, shipmentRow, allocated)) {
          continue;
        }

        const offeredWeight = Number(t2Row.offered_weight_kg);
        const offeredVolume = Number(t2Row.offered_volume_m3);
        const allocatedWeight = Number(t2Row.allocated_weight_kg || 0);
        const allocatedVolume = Number(t2Row.allocated_volume_m3 || 0);

        const serializedTrip = {
          id: t2Row.id,
          origin_location: t2Row.origin_location,
          destination_location: t2Row.destination_location,
          planned_departure_at: t2Row.planned_departure_at,
          planned_arrival_at: t2Row.planned_arrival_at,
          status: t2Row.status,
          offered_weight_kg: offeredWeight,
          offered_volume_m3: offeredVolume,
          remaining_weight_kg: Number(
            (offeredWeight - allocatedWeight).toFixed(2)
          ),
          remaining_volume_m3: Number(
            (offeredVolume - allocatedVolume).toFixed(2)
          ),
          vehicle: {
            id: t2Row.vehicle_id,
            plate_number: t2Row.plate_number,
            vehicle_type: t2Row.vehicle_type,
          },
        };

        const existingList = compatibleTripsByCompany.get(t2Row.company_id) || [];
        existingList.push(serializedTrip);
        compatibleTripsByCompany.set(t2Row.company_id, existingList);
      }

      interestedOffers = offersRes.rows.map((row) => ({
        recommendation_id: row.recommendation_id,
        provider_company: {
          id: row.provider_company_id,
          name: row.provider_company_name,
          verification_status: row.provider_verification_status,
        },
        first_trip: {
          id: row.first_trip_id,
          origin_location: row.first_trip_origin_location,
          destination_location: row.first_trip_destination_location,
          status: row.first_trip_status,
          planned_departure_at: row.first_trip_planned_departure_at,
          planned_arrival_at: row.first_trip_planned_arrival_at,
        },
        offer_status: "interested",
        matching_return_trips: (
          compatibleTripsByCompany.get(row.provider_company_id) || []
        ).filter((trip) => trip.id !== row.first_trip_id),
      }));
    }
  }

  return {
    shipment: {
      ...serializeShipment(shipmentRow),
      interested_offers: interestedOffers,
    },
  };
}

/**
 * Membuat permintaan pengiriman baru dengan status awal 'open'.
 * Company berstatus pending diperbolehkan membuat permintaan.
 */
export async function createCompanyShipment(userId, payload) {
  assertNoProtectedShipmentFields(payload);
  const company = await resolveCompanyForUser(userId);

  const originLocation = validateRequiredString(
    payload.origin_location,
    "Origin location",
    150,
    "INVALID_ORIGIN_LOCATION"
  );
  const destinationLocation = validateRequiredString(
    payload.destination_location,
    "Destination location",
    150,
    "INVALID_DESTINATION_LOCATION"
  );
  const pickupScheduledAt = parseTimestamp(
    payload.pickup_scheduled_at,
    "Pickup scheduled time",
    "INVALID_PICKUP_TIME"
  );
  const deliveryDeadlineAt = parseTimestamp(
    payload.delivery_deadline_at,
    "Delivery deadline",
    "INVALID_DELIVERY_DEADLINE"
  );

  if (deliveryDeadlineAt.getTime() <= pickupScheduledAt.getTime()) {
    throw new ShipmentError(
      "Delivery deadline must be after pickup scheduled time",
      {
        statusCode: 400,
        code: "INVALID_DELIVERY_DEADLINE",
      }
    );
  }

  const cargoType = validateRequiredString(
    payload.cargo_type,
    "Cargo type",
    100,
    "INVALID_CARGO_TYPE"
  );
  const weightKg = parsePositiveNumber(
    payload.weight_kg,
    "Weight (kg)",
    "INVALID_WEIGHT"
  );
  const volumeM3 = parsePositiveNumber(
    payload.volume_m3,
    "Volume (m3)",
    "INVALID_VOLUME"
  );
  const requiredVehicleType = validateOptionalString(
    payload.required_vehicle_type,
    "Required vehicle type",
    50,
    "INVALID_REQUIRED_VEHICLE_TYPE"
  );
  const notes = validateOptionalString(
    payload.notes,
    "Notes",
    2000,
    "INVALID_NOTES"
  );

  const pool = getDatabasePool();
  const insertRes = await pool.query(
    `INSERT INTO shipment_requests (
       requester_company_id,
       origin_location,
       destination_location,
       pickup_scheduled_at,
       delivery_deadline_at,
       cargo_type,
       weight_kg,
       volume_m3,
       required_vehicle_type,
       status,
       notes
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10)
     RETURNING *, false AS has_active_booking`,
    [
      company.id,
      originLocation,
      destinationLocation,
      pickupScheduledAt.toISOString(),
      deliveryDeadlineAt.toISOString(),
      cargoType,
      weightKg,
      volumeM3,
      requiredVehicleType,
      notes,
    ]
  );

  return serializeShipment(insertRes.rows[0]);
}

/**
 * Mengubah permintaan pengiriman yang masih berstatus 'open'.
 */
export async function updateCompanyShipment(userId, shipmentId, payload) {
  assertValidShipmentUuid(shipmentId, "shipment ID");
  assertNoProtectedShipmentFields(payload);

  const updatableFields = [
    "origin_location",
    "destination_location",
    "pickup_scheduled_at",
    "delivery_deadline_at",
    "cargo_type",
    "weight_kg",
    "volume_m3",
    "required_vehicle_type",
    "notes",
  ];
  const hasUpdates = updatableFields.some((field) => field in payload);
  if (!hasUpdates) {
    throw new ShipmentError("No updatable shipment fields provided", {
      statusCode: 400,
      code: "NO_UPDATES_PROVIDED",
    });
  }

  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
      `SELECT *
       FROM shipment_requests
       WHERE id = $1 AND requester_company_id = $2
       FOR UPDATE`,
      [shipmentId, company.id]
    );

    if (existingRes.rowCount === 0) {
      throw new ShipmentError("Shipment request not found", {
        statusCode: 404,
        code: "SHIPMENT_NOT_FOUND",
      });
    }

    const existing = existingRes.rows[0];
    if (existing.status !== "open") {
      throw new ShipmentError(
        `Shipment request with status '${existing.status}' cannot be edited`,
        {
          statusCode: 409,
          code: "SHIPMENT_NOT_EDITABLE",
        }
      );
    }

    const originLocation =
      "origin_location" in payload
        ? validateRequiredString(
            payload.origin_location,
            "Origin location",
            150,
            "INVALID_ORIGIN_LOCATION"
          )
        : existing.origin_location;

    const destinationLocation =
      "destination_location" in payload
        ? validateRequiredString(
            payload.destination_location,
            "Destination location",
            150,
            "INVALID_DESTINATION_LOCATION"
          )
        : existing.destination_location;

    const pickupScheduledAt =
      "pickup_scheduled_at" in payload
        ? parseTimestamp(
            payload.pickup_scheduled_at,
            "Pickup scheduled time",
            "INVALID_PICKUP_TIME"
          )
        : new Date(existing.pickup_scheduled_at);

    const deliveryDeadlineAt =
      "delivery_deadline_at" in payload
        ? parseTimestamp(
            payload.delivery_deadline_at,
            "Delivery deadline",
            "INVALID_DELIVERY_DEADLINE"
          )
        : new Date(existing.delivery_deadline_at);

    if (deliveryDeadlineAt.getTime() <= pickupScheduledAt.getTime()) {
      throw new ShipmentError(
        "Delivery deadline must be after pickup scheduled time",
        {
          statusCode: 400,
          code: "INVALID_DELIVERY_DEADLINE",
        }
      );
    }

    const cargoType =
      "cargo_type" in payload
        ? validateRequiredString(
            payload.cargo_type,
            "Cargo type",
            100,
            "INVALID_CARGO_TYPE"
          )
        : existing.cargo_type;

    const weightKg =
      "weight_kg" in payload
        ? parsePositiveNumber(
            payload.weight_kg,
            "Weight (kg)",
            "INVALID_WEIGHT"
          )
        : Number(existing.weight_kg);

    const volumeM3 =
      "volume_m3" in payload
        ? parsePositiveNumber(
            payload.volume_m3,
            "Volume (m3)",
            "INVALID_VOLUME"
          )
        : Number(existing.volume_m3);

    const requiredVehicleType =
      "required_vehicle_type" in payload
        ? validateOptionalString(
            payload.required_vehicle_type,
            "Required vehicle type",
            50,
            "INVALID_REQUIRED_VEHICLE_TYPE"
          )
        : existing.required_vehicle_type;

    const notes =
      "notes" in payload
        ? validateOptionalString(
            payload.notes,
            "Notes",
            2000,
            "INVALID_NOTES"
          )
        : existing.notes;

    const updateRes = await client.query(
      `UPDATE shipment_requests
       SET
         origin_location = $1,
         destination_location = $2,
         pickup_scheduled_at = $3,
         delivery_deadline_at = $4,
         cargo_type = $5,
         weight_kg = $6,
         volume_m3 = $7,
         required_vehicle_type = $8,
         notes = $9
       WHERE id = $10 AND requester_company_id = $11
       RETURNING *`,
      [
        originLocation,
        destinationLocation,
        pickupScheduledAt.toISOString(),
        deliveryDeadlineAt.toISOString(),
        cargoType,
        weightKg,
        volumeM3,
        requiredVehicleType,
        notes,
        shipmentId,
        company.id,
      ]
    );

    await client.query("COMMIT");

    return serializeShipment({
      ...updateRes.rows[0],
      has_active_booking: false,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Membatalkan permintaan pengiriman yang masih berstatus 'open'
 * dan belum memiliki booking aktif.
 */
export async function cancelCompanyShipment(userId, shipmentId) {
  assertValidShipmentUuid(shipmentId, "shipment ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
      `SELECT id, status
       FROM shipment_requests
       WHERE id = $1 AND requester_company_id = $2
       FOR UPDATE`,
      [shipmentId, company.id]
    );

    if (existingRes.rowCount === 0) {
      throw new ShipmentError("Shipment request not found", {
        statusCode: 404,
        code: "SHIPMENT_NOT_FOUND",
      });
    }

    const existing = existingRes.rows[0];
    if (existing.status !== "open") {
      throw new ShipmentError(
        `Shipment request with status '${existing.status}' cannot be cancelled`,
        {
          statusCode: 409,
          code: "SHIPMENT_CANNOT_BE_CANCELLED",
        }
      );
    }

    const bookingCheckRes = await client.query(
      `SELECT EXISTS (
         SELECT 1
         FROM bookings
         WHERE shipment_request_id = $1
           AND status IN ('pending', 'confirmed', 'in_progress', 'completed')
       ) AS has_active_booking`,
      [shipmentId]
    );

    if (bookingCheckRes.rows[0]?.has_active_booking) {
      throw new ShipmentError(
        "Shipment request already has an active booking and cannot be cancelled",
        {
          statusCode: 409,
          code: "SHIPMENT_HAS_ACTIVE_BOOKING",
        }
      );
    }

    const cancelRes = await client.query(
      `UPDATE shipment_requests
       SET status = 'cancelled'
       WHERE id = $1 AND requester_company_id = $2
       RETURNING *`,
      [shipmentId, company.id]
    );

    await client.query("COMMIT");

    return serializeShipment({
      ...cancelRes.rows[0],
      has_active_booking: false,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
