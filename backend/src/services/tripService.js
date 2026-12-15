import path from "node:path";
import { getDatabasePool } from "../config/database.js";
import {
  StorageConfigError,
  StorageOperationError,
  readStoredFile,
} from "../config/storage.js";
import { getCompanyProfileByUserId } from "./companyService.js";
import { insertCompanyNotifications } from "./bookingService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ALLOWED_TRIP_STATUSES = [
  "draft",
  "scheduled",
  "in_transit",
  "completed",
  "cancelled",
];

/**
 * Custom error untuk proses Trip Management & Trip Reports.
 */
export class TripError extends Error {
  constructor(message, { statusCode = 400, code = "TRIP_ERROR", details = null } = {}) {
    super(message);
    this.name = "TripError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function assertValidUuid(id, label = "ID") {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new TripError(`Invalid ${label} format`, {
      statusCode: 400,
      code: "INVALID_UUID",
    });
  }
}

export function serializeTrip(row) {
  return {
    id: row.id,
    company_id: row.company_id,
    vehicle_id: row.vehicle_id,
    driver_user_id: row.driver_user_id,
    origin_location: row.origin_location,
    destination_location: row.destination_location,
    origin_address: row.origin_address,
    destination_address: row.destination_address,
    planned_departure_at: row.planned_departure_at,
    planned_arrival_at: row.planned_arrival_at,
    actual_departure_at: row.actual_departure_at,
    actual_arrival_at: row.actual_arrival_at,
    offered_weight_kg: Number(row.offered_weight_kg),
    offered_volume_m3: Number(row.offered_volume_m3),
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    vehicle: row.vehicle_plate_number
      ? {
          id: row.vehicle_id,
          plate_number: row.vehicle_plate_number,
          vehicle_type: row.vehicle_type,
          max_weight_kg: Number(row.vehicle_max_weight_kg),
          max_volume_m3: Number(row.vehicle_max_volume_m3),
          status: row.vehicle_status,
          inspection_status: row.vehicle_inspection_status,
        }
      : undefined,
    driver: row.driver_user_id
      ? {
          user_id: row.driver_user_id,
          full_name: row.driver_full_name,
          email: row.driver_email ?? undefined,
          phone_number: row.driver_phone_number,
          license_number: row.driver_license_number,
          license_type: row.driver_license_type,
          is_active: row.driver_is_active,
        }
      : null,
    reports_count:
      row.reports_count !== undefined ? Number(row.reports_count) : undefined,
  };
}

export function serializeTripReport(row, photoBasePath) {
  return {
    id: row.id,
    trip_id: row.trip_id,
    driver_user_id: row.driver_user_id,
    driver_name: row.driver_full_name || undefined,
    report_type: row.report_type,
    reported_location: row.reported_location,
    description: row.description,
    has_photo: Boolean(row.photo_url),
    photo_download_url: row.photo_url
      ? `${photoBasePath}/${row.trip_id}/reports/${row.id}/photo`
      : null,
    reported_at: row.reported_at,
  };
}

async function resolveCompanyForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new TripError(
      "Company profile must be completed before managing trips",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }
  return profile.company;
}

function validateLocation(value, fieldLabel, code) {
  if (typeof value !== "string") {
    throw new TripError(`${fieldLabel} is required`, {
      statusCode: 400,
      code,
    });
  }
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 150) {
    throw new TripError(`${fieldLabel} must be between 2 and 150 characters`, {
      statusCode: 400,
      code,
    });
  }
  return trimmed;
}

function validateOptionalAddress(value, fieldLabel) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new TripError(`${fieldLabel} must be a valid text`, {
      statusCode: 400,
      code: "INVALID_ADDRESS",
    });
  }
  const trimmed = value.trim();
  if (trimmed.length > 1000) {
    throw new TripError(`${fieldLabel} cannot exceed 1000 characters`, {
      statusCode: 400,
      code: "INVALID_ADDRESS",
    });
  }
  return trimmed.length > 0 ? trimmed : null;
}

function validateSchedule(departureRaw, arrivalRaw) {
  const departureDate = new Date(departureRaw);
  const arrivalDate = new Date(arrivalRaw);

  if (!departureRaw || Number.isNaN(departureDate.getTime())) {
    throw new TripError("planned_departure_at must be a valid ISO timestamp", {
      statusCode: 400,
      code: "INVALID_DEPARTURE_TIME",
    });
  }

  if (!arrivalRaw || Number.isNaN(arrivalDate.getTime())) {
    throw new TripError("planned_arrival_at must be a valid ISO timestamp", {
      statusCode: 400,
      code: "INVALID_ARRIVAL_TIME",
    });
  }

  if (arrivalDate <= departureDate) {
    throw new TripError(
      "planned_arrival_at must be later than planned_departure_at",
      {
        statusCode: 400,
        code: "INVALID_SCHEDULE_WINDOW",
      }
    );
  }

  return {
    plannedDepartureIso: departureDate.toISOString(),
    plannedArrivalIso: arrivalDate.toISOString(),
  };
}

function validateNonNegativeNumber(value, label, code) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new TripError(`${label} must be a non-negative number`, {
      statusCode: 400,
      code,
    });
  }
  return num;
}

function rejectProtectedTripFields(payload = {}) {
  if (payload.company_id !== undefined) {
    throw new TripError("company_id cannot be specified or modified", {
      statusCode: 403,
      code: "PROTECTED_FIELD_RESTRICTED",
    });
  }

  if (payload.status !== undefined) {
    throw new TripError("Trip status cannot be set directly", {
      statusCode: 403,
      code: "PROTECTED_FIELD_RESTRICTED",
    });
  }
}

/**
 * Mengunci kendaraan lalu pengemudi (urutan deterministik anti-deadlock),
 * memvalidasi kepemilikan & kapasitas, serta mengecek bentrokan jadwal aktif.
 */
async function lockAndValidateTripResources(
  client,
  {
    companyId,
    vehicleId,
    driverUserId,
    plannedDepartureIso,
    plannedArrivalIso,
    offeredWeightKg,
    offeredVolumeM3,
    excludeTripId = null,
    requireOperationalReadiness = false,
  }
) {
  // 1. Kunci baris kendaraan terlebih dahulu
  const vehicleRes = await client.query(
    `SELECT
       id, company_id, plate_number, vehicle_type,
       max_weight_kg, max_volume_m3, status, inspection_status
     FROM vehicles
     WHERE id = $1
     FOR UPDATE`,
    [vehicleId]
  );

  const vehicle = vehicleRes.rows[0];
  if (!vehicle || vehicle.company_id !== companyId) {
    throw new TripError("Vehicle not found or does not belong to your company", {
      statusCode: 404,
      code: "VEHICLE_NOT_FOUND",
    });
  }

  if (offeredWeightKg > Number(vehicle.max_weight_kg)) {
    throw new TripError(
      `offered_weight_kg (${offeredWeightKg} kg) exceeds vehicle max capacity (${Number(vehicle.max_weight_kg)} kg)`,
      {
        statusCode: 400,
        code: "CAPACITY_EXCEEDS_VEHICLE",
      }
    );
  }

  if (offeredVolumeM3 > Number(vehicle.max_volume_m3)) {
    throw new TripError(
      `offered_volume_m3 (${offeredVolumeM3} m³) exceeds vehicle max capacity (${Number(vehicle.max_volume_m3)} m³)`,
      {
        statusCode: 400,
        code: "CAPACITY_EXCEEDS_VEHICLE",
      }
    );
  }

  if (requireOperationalReadiness) {
    if (vehicle.status !== "active") {
      throw new TripError(
        `Vehicle must have operational status 'active' before publishing (current: '${vehicle.status}')`,
        {
          statusCode: 409,
          code: "VEHICLE_NOT_ACTIVE",
        }
      );
    }

    if (vehicle.inspection_status === "not_roadworthy") {
      throw new TripError(
        "Vehicles marked as 'not_roadworthy' cannot be published",
        {
          statusCode: 409,
          code: "VEHICLE_NOT_ROADWORTHY",
        }
      );
    }
  }

  // 2. Kunci baris pengemudi berikutnya (jika diisi)
  let driver = null;
  if (driverUserId) {
    const driverRes = await client.query(
      `SELECT
         dp.id, dp.user_id, dp.company_id, dp.full_name, u.is_active
       FROM driver_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE dp.user_id = $1
       FOR UPDATE`,
      [driverUserId]
    );

    driver = driverRes.rows[0];
    if (!driver || driver.company_id !== companyId) {
      throw new TripError(
        "Driver not found or does not belong to your company",
        {
          statusCode: 404,
          code: "DRIVER_NOT_FOUND",
        }
      );
    }

    if (!driver.is_active) {
      throw new TripError("Assigned driver account is inactive", {
        statusCode: 409,
        code: "DRIVER_INACTIVE",
      });
    }
  } else if (requireOperationalReadiness) {
    throw new TripError(
      "An active driver must be assigned before publishing a trip",
      {
        statusCode: 400,
        code: "DRIVER_REQUIRED_TO_PUBLISH",
      }
    );
  }

  // 3. Periksa bentrokan jadwal pada trip aktif (abaikan status 'cancelled')
  const overlapRes = await client.query(
    `SELECT id, vehicle_id, driver_user_id, status, planned_departure_at, planned_arrival_at
     FROM trips
     WHERE status <> 'cancelled'
       AND ($1::uuid IS NULL OR id <> $1)
       AND planned_departure_at < $3::timestamptz
       AND planned_arrival_at > $2::timestamptz
       AND (
         vehicle_id = $4
         OR ($5::uuid IS NOT NULL AND driver_user_id = $5)
       )
     LIMIT 1`,
    [
      excludeTripId,
      plannedDepartureIso,
      plannedArrivalIso,
      vehicleId,
      driverUserId || null,
    ]
  );

  const conflict = overlapRes.rows[0];
  if (conflict) {
    if (conflict.vehicle_id === vehicleId) {
      throw new TripError(
        "Vehicle already has an overlapping active trip during the selected schedule",
        {
          statusCode: 409,
          code: "VEHICLE_SCHEDULE_CONFLICT",
        }
      );
    }

    throw new TripError(
      "Assigned driver already has an overlapping active trip during the selected schedule",
      {
        statusCode: 409,
        code: "DRIVER_SCHEDULE_CONFLICT",
      }
    );
  }

  return { vehicle, driver };
}

/**
 * Menampilkan daftar perjalanan milik perusahaan yang sedang login.
 */
export async function listCompanyTrips(userId, filters = {}) {
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const conditions = ["t.company_id = $1"];
  const params = [company.id];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_TRIP_STATUSES.includes(statusFilter)) {
      throw new TripError("Invalid trip status filter", {
        statusCode: 400,
        code: "INVALID_TRIP_STATUS",
      });
    }
    params.push(statusFilter);
    conditions.push(`t.status = $${params.length}`);
  }

  if (typeof filters.search === "string" && filters.search.trim().length > 0) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(
      `(t.origin_location ILIKE $${params.length} OR t.destination_location ILIKE $${params.length})`
    );
  }

  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(filters.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const whereClause = conditions.join(" AND ");
  const listParams = [...params, limit, offset];

  const [listRes, countRes, summaryRes] = await Promise.all([
    pool.query(
      `SELECT
         t.*,
         v.plate_number AS vehicle_plate_number,
         v.vehicle_type,
         v.max_weight_kg AS vehicle_max_weight_kg,
         v.max_volume_m3 AS vehicle_max_volume_m3,
         v.status AS vehicle_status,
         v.inspection_status AS vehicle_inspection_status,
         dp.full_name AS driver_full_name,
         dp.phone_number AS driver_phone_number,
         dp.license_number AS driver_license_number,
         dp.license_type AS driver_license_type,
         u.email AS driver_email,
         u.is_active AS driver_is_active,
         (SELECT COUNT(*)::int FROM trip_reports tr WHERE tr.trip_id = t.id) AS reports_count
       FROM trips t
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       LEFT JOIN users u ON u.id = dp.user_id
       WHERE ${whereClause}
       ORDER BY t.planned_departure_at DESC, t.created_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total_items
       FROM trips t
       WHERE ${whereClause}`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
         COUNT(*) FILTER (WHERE status = 'scheduled')::int AS scheduled,
         COUNT(*) FILTER (WHERE status = 'in_transit')::int AS in_transit,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
         COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
       FROM trips
       WHERE company_id = $1`,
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
    trips: listRes.rows.map(serializeTrip),
  };
}

/**
 * Mengambil detail perjalanan milik perusahaan yang login beserta laporan pengemudi.
 */
export async function getCompanyTripById(userId, tripId) {
  assertValidUuid(tripId, "trip ID");
  const company = await resolveCompanyForUser(userId);
  const pool = getDatabasePool();

  const [tripRes, reportsRes] = await Promise.all([
    pool.query(
      `SELECT
         t.*,
         v.plate_number AS vehicle_plate_number,
         v.vehicle_type,
         v.max_weight_kg AS vehicle_max_weight_kg,
         v.max_volume_m3 AS vehicle_max_volume_m3,
         v.status AS vehicle_status,
         v.inspection_status AS vehicle_inspection_status,
         dp.full_name AS driver_full_name,
         dp.phone_number AS driver_phone_number,
         dp.license_number AS driver_license_number,
         dp.license_type AS driver_license_type,
         u.email AS driver_email,
         u.is_active AS driver_is_active
       FROM trips t
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       LEFT JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       LEFT JOIN users u ON u.id = dp.user_id
       WHERE t.id = $1 AND t.company_id = $2
       LIMIT 1`,
      [tripId, company.id]
    ),
    pool.query(
      `SELECT
         tr.*,
         dp.full_name AS driver_full_name
       FROM trip_reports tr
       LEFT JOIN driver_profiles dp ON dp.user_id = tr.driver_user_id
       WHERE tr.trip_id = $1
       ORDER BY tr.reported_at ASC`,
      [tripId]
    ),
  ]);

  if (tripRes.rows.length === 0) {
    throw new TripError("Trip not found", {
      statusCode: 404,
      code: "TRIP_NOT_FOUND",
    });
  }

  return {
    trip: serializeTrip(tripRes.rows[0]),
    reports: reportsRes.rows.map((row) =>
      serializeTripReport(row, "/api/trips")
    ),
  };
}

/**
 * Membuat rencana perjalanan baru dengan status awal 'draft'.
 */
export async function createCompanyTrip(userId, payload = {}) {
  const company = await resolveCompanyForUser(userId);
  rejectProtectedTripFields(payload);

  assertValidUuid(payload.vehicle_id, "vehicle_id");
  const vehicleId = payload.vehicle_id;

  const rawDriverId = payload.driver_user_id;
  let driverUserId = null;
  if (rawDriverId !== undefined && rawDriverId !== null && rawDriverId !== "") {
    assertValidUuid(rawDriverId, "driver_user_id");
    driverUserId = rawDriverId;
  }

  const originLocation = validateLocation(
    payload.origin_location,
    "origin_location",
    "INVALID_ORIGIN_LOCATION"
  );
  const destinationLocation = validateLocation(
    payload.destination_location,
    "destination_location",
    "INVALID_DESTINATION_LOCATION"
  );
  const originAddress = validateOptionalAddress(
    payload.origin_address,
    "origin_address"
  );
  const destinationAddress = validateOptionalAddress(
    payload.destination_address,
    "destination_address"
  );
  const { plannedDepartureIso, plannedArrivalIso } = validateSchedule(
    payload.planned_departure_at,
    payload.planned_arrival_at
  );
  const offeredWeightKg = validateNonNegativeNumber(
    payload.offered_weight_kg,
    "offered_weight_kg",
    "INVALID_OFFERED_WEIGHT"
  );
  const offeredVolumeM3 = validateNonNegativeNumber(
    payload.offered_volume_m3,
    "offered_volume_m3",
    "INVALID_OFFERED_VOLUME"
  );

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await lockAndValidateTripResources(client, {
      companyId: company.id,
      vehicleId,
      driverUserId,
      plannedDepartureIso,
      plannedArrivalIso,
      offeredWeightKg,
      offeredVolumeM3,
      requireOperationalReadiness: false,
    });

    const insertRes = await client.query(
      `INSERT INTO trips (
         company_id,
         vehicle_id,
         driver_user_id,
         origin_location,
         destination_location,
         origin_address,
         destination_address,
         planned_departure_at,
         planned_arrival_at,
         offered_weight_kg,
         offered_volume_m3,
         status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'draft')
       RETURNING id`,
      [
        company.id,
        vehicleId,
        driverUserId,
        originLocation,
        destinationLocation,
        originAddress,
        destinationAddress,
        plannedDepartureIso,
        plannedArrivalIso,
        offeredWeightKg,
        offeredVolumeM3,
      ]
    );

    await client.query("COMMIT");

    const detail = await getCompanyTripById(userId, insertRes.rows[0].id);
    return detail.trip;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Memperbarui detail perjalanan yang masih berstatus 'draft'.
 */
export async function updateCompanyTrip(userId, tripId, payload = {}) {
  assertValidUuid(tripId, "trip ID");
  const company = await resolveCompanyForUser(userId);
  rejectProtectedTripFields(payload);

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
      `SELECT *
       FROM trips
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [tripId, company.id]
    );

    const existing = existingRes.rows[0];
    if (!existing) {
      throw new TripError("Trip not found", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }

    if (existing.status !== "draft") {
      throw new TripError("Only draft trips can be edited", {
        statusCode: 409,
        code: "TRIP_NOT_EDITABLE",
      });
    }

    const nextVehicleId =
      payload.vehicle_id !== undefined
        ? (assertValidUuid(payload.vehicle_id, "vehicle_id"), payload.vehicle_id)
        : existing.vehicle_id;

    let nextDriverUserId = existing.driver_user_id;
    if (payload.driver_user_id !== undefined) {
      if (payload.driver_user_id === null || payload.driver_user_id === "") {
        nextDriverUserId = null;
      } else {
        assertValidUuid(payload.driver_user_id, "driver_user_id");
        nextDriverUserId = payload.driver_user_id;
      }
    }

    const nextOrigin =
      payload.origin_location !== undefined
        ? validateLocation(
            payload.origin_location,
            "origin_location",
            "INVALID_ORIGIN_LOCATION"
          )
        : existing.origin_location;

    const nextDestination =
      payload.destination_location !== undefined
        ? validateLocation(
            payload.destination_location,
            "destination_location",
            "INVALID_DESTINATION_LOCATION"
          )
        : existing.destination_location;

    const nextOriginAddress =
      payload.origin_address !== undefined
        ? validateOptionalAddress(payload.origin_address, "origin_address")
        : existing.origin_address;

    const nextDestinationAddress =
      payload.destination_address !== undefined
        ? validateOptionalAddress(
            payload.destination_address,
            "destination_address"
          )
        : existing.destination_address;

    const { plannedDepartureIso, plannedArrivalIso } = validateSchedule(
      payload.planned_departure_at !== undefined
        ? payload.planned_departure_at
        : existing.planned_departure_at,
      payload.planned_arrival_at !== undefined
        ? payload.planned_arrival_at
        : existing.planned_arrival_at
    );

    const nextWeight =
      payload.offered_weight_kg !== undefined
        ? validateNonNegativeNumber(
            payload.offered_weight_kg,
            "offered_weight_kg",
            "INVALID_OFFERED_WEIGHT"
          )
        : Number(existing.offered_weight_kg);

    const nextVolume =
      payload.offered_volume_m3 !== undefined
        ? validateNonNegativeNumber(
            payload.offered_volume_m3,
            "offered_volume_m3",
            "INVALID_OFFERED_VOLUME"
          )
        : Number(existing.offered_volume_m3);

    await lockAndValidateTripResources(client, {
      companyId: company.id,
      vehicleId: nextVehicleId,
      driverUserId: nextDriverUserId,
      plannedDepartureIso,
      plannedArrivalIso,
      offeredWeightKg: nextWeight,
      offeredVolumeM3: nextVolume,
      excludeTripId: tripId,
      requireOperationalReadiness: false,
    });

    await client.query(
      `UPDATE trips
       SET
         vehicle_id = $1,
         driver_user_id = $2,
         origin_location = $3,
         destination_location = $4,
         origin_address = $5,
         destination_address = $6,
         planned_departure_at = $7,
         planned_arrival_at = $8,
         offered_weight_kg = $9,
         offered_volume_m3 = $10
       WHERE id = $11 AND company_id = $12`,
      [
        nextVehicleId,
        nextDriverUserId,
        nextOrigin,
        nextDestination,
        nextOriginAddress,
        nextDestinationAddress,
        plannedDepartureIso,
        plannedArrivalIso,
        nextWeight,
        nextVolume,
        tripId,
        company.id,
      ]
    );

    await client.query("COMMIT");

    const detail = await getCompanyTripById(userId, tripId);
    return detail.trip;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mempublikasikan perjalanan dari status 'draft' menjadi 'scheduled'.
 */
export async function publishCompanyTrip(userId, tripId) {
  assertValidUuid(tripId, "trip ID");
  const company = await resolveCompanyForUser(userId);

  if (company.verification_status !== "verified") {
    throw new TripError(
      "Only verified companies can publish trips",
      {
        statusCode: 403,
        code: "COMPANY_NOT_VERIFIED",
      }
    );
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const tripRes = await client.query(
      `SELECT *
       FROM trips
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [tripId, company.id]
    );

    const trip = tripRes.rows[0];
    if (!trip) {
      throw new TripError("Trip not found", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }

    if (trip.status !== "draft") {
      throw new TripError("Only draft trips can be published", {
        statusCode: 409,
        code: "TRIP_NOT_PUBLISHABLE",
      });
    }

    const { plannedDepartureIso, plannedArrivalIso } = validateSchedule(
      trip.planned_departure_at,
      trip.planned_arrival_at
    );

    const { vehicle } = await lockAndValidateTripResources(client, {
      companyId: company.id,
      vehicleId: trip.vehicle_id,
      driverUserId: trip.driver_user_id,
      plannedDepartureIso,
      plannedArrivalIso,
      offeredWeightKg: Number(trip.offered_weight_kg),
      offeredVolumeM3: Number(trip.offered_volume_m3),
      excludeTripId: tripId,
      requireOperationalReadiness: true,
    });

    await client.query(
      `UPDATE trips
       SET status = 'scheduled'
       WHERE id = $1 AND company_id = $2`,
      [tripId, company.id]
    );

    await client.query("COMMIT");

    let inspectionWarning = null;
    if (
      vehicle.inspection_status === "unknown" ||
      vehicle.inspection_status === "needs_attention"
    ) {
      inspectionWarning = `Perhatian: status inspeksi kendaraan saat ini '${vehicle.inspection_status}' (belum dinyatakan layak jalan).`;
    }

    const detail = await getCompanyTripById(userId, tripId);
    return {
      trip: detail.trip,
      inspection_warning: inspectionWarning,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Membatalkan perjalanan yang masih berstatus 'draft' atau 'scheduled'.
 */
export async function cancelCompanyTrip(userId, tripId) {
  assertValidUuid(tripId, "trip ID");
  const company = await resolveCompanyForUser(userId);

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const tripRes = await client.query(
      `SELECT id, status, origin_location, destination_location
       FROM trips
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [tripId, company.id]
    );

    const trip = tripRes.rows[0];
    if (!trip) {
      throw new TripError("Trip not found", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }

    if (trip.status !== "draft" && trip.status !== "scheduled") {
      throw new TripError(
        `Trips with status '${trip.status}' cannot be cancelled via this endpoint`,
        {
          statusCode: 409,
          code: "TRIP_CANNOT_BE_CANCELLED",
        }
      );
    }

    // Tolak pembatalan trip apabila sudah ada booking aktif (confirmed/in_progress/completed)
    const activeBookingCheck = await client.query(
      `SELECT 1
       FROM bookings
       WHERE trip_id = $1
         AND status IN ('confirmed', 'in_progress', 'completed')
       LIMIT 1`,
      [tripId]
    );
    if (activeBookingCheck.rowCount > 0) {
      throw new TripError(
        "Trip cannot be cancelled while it has active confirmed bookings; cancel the bookings first",
        {
          statusCode: 409,
          code: "TRIP_HAS_ACTIVE_BOOKINGS",
        }
      );
    }

    // Batalkan booking pending pada trip ini dan beritahu requester
    const cancelledPendingRes = await client.query(
      `UPDATE bookings
       SET status = 'cancelled'
       WHERE trip_id = $1 AND status = 'pending'
       RETURNING id, requester_company_id, shipment_request_id`,
      [tripId]
    );

    for (const pendingBooking of cancelledPendingRes.rows) {
      await insertCompanyNotifications(
        client,
        pendingBooking.requester_company_id,
        {
          notificationType: "booking_cancelled",
          title: "Permintaan Booking Dibatalkan",
          message: `Trip untuk rute ${trip.origin_location} → ${trip.destination_location} dibatalkan oleh penyedia armada sehingga booking pending Anda otomatis dibatalkan.`,
          metadata: {
            booking_id: pendingBooking.id,
            trip_id: tripId,
            shipment_request_id: pendingBooking.shipment_request_id,
          },
        }
      );
    }

    await client.query(
      `UPDATE trips
       SET status = 'cancelled'
       WHERE id = $1 AND company_id = $2`,
      [tripId, company.id]
    );

    await client.query("COMMIT");

    const detail = await getCompanyTripById(userId, tripId);
    return detail.trip;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mengambil foto bukti laporan perjalanan secara aman untuk Company pemilik trip
 * atau Driver yang ditugaskan pada trip tersebut.
 */
export async function getAuthorizedTripReportPhoto(user, tripId, reportId) {
  assertValidUuid(tripId, "trip ID");
  assertValidUuid(reportId, "report ID");

  const pool = getDatabasePool();
  const res = await pool.query(
    `SELECT
       tr.id,
       tr.trip_id,
       tr.photo_url,
       tr.report_type,
       t.company_id,
       t.driver_user_id
     FROM trip_reports tr
     INNER JOIN trips t ON t.id = tr.trip_id
     WHERE tr.id = $1 AND tr.trip_id = $2
     LIMIT 1`,
    [reportId, tripId]
  );

  const row = res.rows[0];
  if (!row || !row.photo_url) {
    throw new TripError("Trip report photo not found", {
      statusCode: 404,
      code: "REPORT_PHOTO_NOT_FOUND",
    });
  }

  if (user.account_type === "company") {
    const profile = await getCompanyProfileByUserId(user.id);
    if (!profile) {
      throw new TripError("Trip report photo not found", {
        statusCode: 404,
        code: "REPORT_PHOTO_NOT_FOUND",
      });
    }

    if (profile.company.id !== row.company_id) {
      const bookingAccessRes = await pool.query(
        `SELECT 1
         FROM bookings b
         WHERE b.trip_id = $1
           AND b.requester_company_id = $2
           AND b.status IN ('confirmed', 'in_progress', 'completed')
         LIMIT 1`,
        [row.trip_id, profile.company.id]
      );

      if (bookingAccessRes.rowCount === 0) {
        throw new TripError("Trip report photo not found", {
          statusCode: 404,
          code: "REPORT_PHOTO_NOT_FOUND",
        });
      }
    }
  } else if (user.account_type === "driver") {
    if (row.driver_user_id !== user.id) {
      throw new TripError("Trip report photo not found", {
        statusCode: 404,
        code: "REPORT_PHOTO_NOT_FOUND",
      });
    }
  } else {
    throw new TripError("Forbidden", {
      statusCode: 403,
      code: "FORBIDDEN",
    });
  }

  let storedFile;
  try {
    storedFile = await readStoredFile(row.photo_url);
  } catch (error) {
    if (error instanceof StorageConfigError) {
      throw new TripError(error.message, {
        statusCode: 500,
        code: error.code,
      });
    }
    throw new TripError("Failed to read trip report photo from storage", {
      statusCode: error instanceof StorageOperationError ? error.statusCode : 502,
      code: error?.code || "STORAGE_READ_FAILED",
    });
  }

  if (!storedFile) {
    throw new TripError("Report photo file not found in storage", {
      statusCode: 404,
      code: "REPORT_PHOTO_MISSING",
    });
  }

  const ext = path.posix.extname(storedFile.storageKey).toLowerCase();
  return {
    stream: storedFile.stream,
    contentType: storedFile.contentType,
    downloadFilename: `trip-report-${row.report_type}-${row.id.slice(0, 8)}${ext}`,
  };
}
