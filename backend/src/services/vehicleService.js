import { getDatabasePool } from "../config/database.js";
import { getCompanyProfileByUserId } from "./companyService.js";
import { listVehicleInspectionsByVehicleId } from "./vehicleInspectionService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const ALLOWED_VEHICLE_STATUSES = [
  "active",
  "in_maintenance",
  "inactive",
  "retired",
];

/**
 * Custom error untuk proses manajemen armada kendaraan.
 */
export class VehicleError extends Error {
  constructor(message, { statusCode = 400, code = "VEHICLE_ERROR", details = null } = {}) {
    super(message);
    this.name = "VehicleError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function assertValidUuid(id) {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new VehicleError("Invalid vehicle ID format", {
      statusCode: 400,
      code: "INVALID_VEHICLE_ID",
    });
  }
}

export function serializeVehicle(row) {
  return {
    id: row.id,
    company_id: row.company_id,
    plate_number: row.plate_number,
    vehicle_type: row.vehicle_type,
    max_weight_kg: Number(row.max_weight_kg),
    max_volume_m3: Number(row.max_volume_m3),
    allowed_cargo_types: Array.isArray(row.allowed_cargo_types)
      ? row.allowed_cargo_types
      : [],
    status: row.status,
    inspection_status: row.inspection_status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Mengambil company_id milik akun Company yang sedang login melalui company_members.
 * Perusahaan berstatus pending tetap diizinkan mengelola inventaris armada.
 */
async function resolveCompanyContextForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);

  if (!profile) {
    throw new VehicleError(
      "Company profile must be completed before managing vehicles",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }

  return profile.company;
}

function validatePlateNumber(plateNumber) {
  if (typeof plateNumber !== "string") {
    throw new VehicleError("Plate number is required", {
      statusCode: 400,
      code: "INVALID_PLATE_NUMBER",
    });
  }

  const normalized = plateNumber.trim().replace(/\s+/g, " ").toUpperCase();
  if (normalized.length < 3 || normalized.length > 20) {
    throw new VehicleError("Plate number must be between 3 and 20 characters", {
      statusCode: 400,
      code: "INVALID_PLATE_NUMBER",
    });
  }

  return normalized;
}

function validateVehicleType(vehicleType) {
  if (typeof vehicleType !== "string") {
    throw new VehicleError("Vehicle type is required", {
      statusCode: 400,
      code: "INVALID_VEHICLE_TYPE",
    });
  }

  const normalized = vehicleType.trim();
  if (normalized.length < 2 || normalized.length > 50) {
    throw new VehicleError("Vehicle type must be between 2 and 50 characters", {
      statusCode: 400,
      code: "INVALID_VEHICLE_TYPE",
    });
  }

  return normalized;
}

function validatePositiveNumeric(value, fieldLabel, code, maxAllowed) {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > maxAllowed) {
    throw new VehicleError(`${fieldLabel} must be a positive number`, {
      statusCode: 400,
      code,
    });
  }

  return parsed;
}

function validateAllowedCargoTypes(cargoTypes) {
  if (!Array.isArray(cargoTypes)) {
    throw new VehicleError("allowed_cargo_types must be an array of strings", {
      statusCode: 400,
      code: "INVALID_CARGO_TYPES",
    });
  }

  if (cargoTypes.length > 30) {
    throw new VehicleError("allowed_cargo_types cannot exceed 30 items", {
      statusCode: 400,
      code: "INVALID_CARGO_TYPES",
    });
  }

  const seen = new Set();
  const normalized = [];

  for (const item of cargoTypes) {
    if (typeof item !== "string") {
      throw new VehicleError("Each cargo type must be a string", {
        statusCode: 400,
        code: "INVALID_CARGO_TYPES",
      });
    }

    const trimmed = item.trim();
    if (trimmed.length === 0 || trimmed.length > 60) {
      throw new VehicleError(
        "Each cargo type must be between 1 and 60 characters",
        {
          statusCode: 400,
          code: "INVALID_CARGO_TYPES",
        }
      );
    }

    const dedupeKey = trimmed.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      normalized.push(trimmed);
    }
  }

  return normalized;
}

function rejectProtectedFields(payload = {}) {
  if (payload.inspection_status !== undefined) {
    throw new VehicleError(
      "inspection_status cannot be set or modified directly by company accounts",
      {
        statusCode: 403,
        code: "INSPECTION_STATUS_RESTRICTED",
      }
    );
  }

  if (payload.company_id !== undefined) {
    throw new VehicleError("company_id cannot be specified or modified", {
      statusCode: 403,
      code: "COMPANY_ID_RESTRICTED",
    });
  }
}

/**
 * Menampilkan seluruh kendaraan milik perusahaan yang sedang login beserta ringkasan jumlahnya.
 */
export async function listCompanyVehicles(userId, filters = {}) {
  const company = await resolveCompanyContextForUser(userId);
  const pool = getDatabasePool();

  const conditions = ["company_id = $1"];
  const params = [company.id];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_VEHICLE_STATUSES.includes(statusFilter)) {
      throw new VehicleError("Invalid vehicle status filter", {
        statusCode: 400,
        code: "INVALID_VEHICLE_STATUS",
      });
    }
    params.push(statusFilter);
    conditions.push(`status = $${params.length}`);
  }

  if (
    typeof filters.vehicle_type === "string" &&
    filters.vehicle_type.trim().length > 0
  ) {
    params.push(`%${filters.vehicle_type.trim()}%`);
    conditions.push(`vehicle_type ILIKE $${params.length}`);
  }

  if (typeof filters.search === "string" && filters.search.trim().length > 0) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`plate_number ILIKE $${params.length}`);
  }

  const whereClause = conditions.join(" AND ");

  const [listResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at
       FROM vehicles
       WHERE ${whereClause}
       ORDER BY created_at DESC`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE status = 'active')::int AS active,
         COUNT(*) FILTER (WHERE status = 'in_maintenance')::int AS in_maintenance,
         COUNT(*) FILTER (WHERE status = 'inactive')::int AS inactive,
         COUNT(*) FILTER (WHERE status = 'retired')::int AS retired
       FROM vehicles
       WHERE company_id = $1`,
      [company.id]
    ),
  ]);

  return {
    company: {
      id: company.id,
      name: company.name,
      verification_status: company.verification_status,
    },
    summary: summaryResult.rows[0],
    vehicles: listResult.rows.map(serializeVehicle),
  };
}

/**
 * Mendaftarkan kendaraan baru untuk perusahaan yang sedang login.
 * Status awal selalu 'active' dan inspection_status selalu 'unknown'.
 */
export async function createCompanyVehicle(userId, payload = {}) {
  const company = await resolveCompanyContextForUser(userId);
  rejectProtectedFields(payload);

  const plateNumber = validatePlateNumber(payload.plate_number);
  const vehicleType = validateVehicleType(payload.vehicle_type);
  const maxWeightKg = validatePositiveNumeric(
    payload.max_weight_kg,
    "Maximum weight (kg)",
    "INVALID_MAX_WEIGHT",
    9999999999.99
  );
  const maxVolumeM3 = validatePositiveNumeric(
    payload.max_volume_m3,
    "Maximum volume (m3)",
    "INVALID_MAX_VOLUME",
    999999999.999
  );
  const allowedCargoTypes = validateAllowedCargoTypes(
    payload.allowed_cargo_types ?? []
  );

  const pool = getDatabasePool();

  try {
    const result = await pool.query(
      `INSERT INTO vehicles (
         company_id,
         plate_number,
         vehicle_type,
         max_weight_kg,
         max_volume_m3,
         allowed_cargo_types,
         status,
         inspection_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active', 'unknown')
       RETURNING
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at`,
      [
        company.id,
        plateNumber,
        vehicleType,
        maxWeightKg,
        maxVolumeM3,
        allowedCargoTypes,
      ]
    );

    return serializeVehicle(result.rows[0]);
  } catch (error) {
    if (error?.code === "23505") {
      throw new VehicleError(
        "A vehicle with this plate number is already registered",
        {
          statusCode: 409,
          code: "PLATE_NUMBER_ALREADY_EXISTS",
        }
      );
    }

    throw error;
  }
}

/**
 * Mengambil detail satu kendaraan milik perusahaan yang sedang login.
 */
export async function getCompanyVehicleById(userId, vehicleId) {
  assertValidUuid(vehicleId);
  const company = await resolveCompanyContextForUser(userId);
  const pool = getDatabasePool();

  const result = await pool.query(
    `SELECT
       id, company_id, plate_number, vehicle_type,
       max_weight_kg, max_volume_m3, allowed_cargo_types,
       status, inspection_status, created_at, updated_at
     FROM vehicles
     WHERE id = $1 AND company_id = $2
     LIMIT 1`,
    [vehicleId, company.id]
  );

  if (result.rows.length === 0) {
    throw new VehicleError("Vehicle not found", {
      statusCode: 404,
      code: "VEHICLE_NOT_FOUND",
    });
  }

  return serializeVehicle(result.rows[0]);
}

/**
 * Mengambil detail kendaraan milik perusahaan beserta riwayat inspeksi (read-only).
 */
export async function getCompanyVehicleDetailWithInspections(userId, vehicleId) {
  const vehicle = await getCompanyVehicleById(userId, vehicleId);
  const pool = getDatabasePool();
  const inspections = await listVehicleInspectionsByVehicleId(pool, vehicle.id);

  return {
    vehicle,
    inspections,
  };
}

/**
 * Memperbarui data kendaraan milik perusahaan yang login.
 * Tidak mengizinkan perubahan company_id atau inspection_status.
 */
export async function updateCompanyVehicle(userId, vehicleId, payload = {}) {
  assertValidUuid(vehicleId);
  const company = await resolveCompanyContextForUser(userId);
  rejectProtectedFields(payload);

  if (payload.status !== undefined) {
    throw new VehicleError(
      "Use PATCH /api/vehicles/:id/status to change operational status",
      {
        statusCode: 400,
        code: "USE_STATUS_ENDPOINT",
      }
    );
  }

  const updates = [];
  const params = [];

  if (payload.plate_number !== undefined) {
    params.push(validatePlateNumber(payload.plate_number));
    updates.push(`plate_number = $${params.length}`);
  }

  if (payload.vehicle_type !== undefined) {
    params.push(validateVehicleType(payload.vehicle_type));
    updates.push(`vehicle_type = $${params.length}`);
  }

  if (payload.max_weight_kg !== undefined) {
    params.push(
      validatePositiveNumeric(
        payload.max_weight_kg,
        "Maximum weight (kg)",
        "INVALID_MAX_WEIGHT",
        9999999999.99
      )
    );
    updates.push(`max_weight_kg = $${params.length}`);
  }

  if (payload.max_volume_m3 !== undefined) {
    params.push(
      validatePositiveNumeric(
        payload.max_volume_m3,
        "Maximum volume (m3)",
        "INVALID_MAX_VOLUME",
        999999999.999
      )
    );
    updates.push(`max_volume_m3 = $${params.length}`);
  }

  if (payload.allowed_cargo_types !== undefined) {
    params.push(validateAllowedCargoTypes(payload.allowed_cargo_types));
    updates.push(`allowed_cargo_types = $${params.length}`);
  }

  if (updates.length === 0) {
    throw new VehicleError("No valid vehicle fields provided for update", {
      statusCode: 400,
      code: "NO_UPDATE_FIELDS",
    });
  }

  params.push(vehicleId, company.id);
  const pool = getDatabasePool();

  try {
    const result = await pool.query(
      `UPDATE vehicles
       SET ${updates.join(", ")}
       WHERE id = $${params.length - 1} AND company_id = $${params.length}
       RETURNING
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at`,
      params
    );

    if (result.rows.length === 0) {
      throw new VehicleError("Vehicle not found", {
        statusCode: 404,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    return serializeVehicle(result.rows[0]);
  } catch (error) {
    if (error instanceof VehicleError) {
      throw error;
    }

    if (error?.code === "23505") {
      throw new VehicleError(
        "A vehicle with this plate number is already registered",
        {
          statusCode: 409,
          code: "PLATE_NUMBER_ALREADY_EXISTS",
        }
      );
    }

    throw error;
  }
}

/**
 * Mengubah status operasional kendaraan dengan memeriksa kebijakan status,
 * riwayat inspeksi, dan perjalanan aktif terkait.
 */
export async function updateCompanyVehicleStatus(userId, vehicleId, payload = {}) {
  assertValidUuid(vehicleId);
  const company = await resolveCompanyContextForUser(userId);
  rejectProtectedFields(payload);

  const nextStatus =
    typeof payload.status === "string" ? payload.status.trim() : "";

  if (!ALLOWED_VEHICLE_STATUSES.includes(nextStatus)) {
    throw new VehicleError(
      `Invalid status. Allowed values: ${ALLOWED_VEHICLE_STATUSES.join(", ")}`,
      {
        statusCode: 400,
        code: "INVALID_VEHICLE_STATUS",
      }
    );
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const vehicleResult = await client.query(
      `SELECT
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at
       FROM vehicles
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [vehicleId, company.id]
    );

    const vehicle = vehicleResult.rows[0];
    if (!vehicle) {
      throw new VehicleError("Vehicle not found", {
        statusCode: 404,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    // Kebijakan 1: Kendaraan berstatus retired bersifat final dan tidak dapat diaktifkan kembali
    if (vehicle.status === "retired" && nextStatus !== "retired") {
      throw new VehicleError(
        "Retired vehicles cannot be reactivated or moved to another operational status",
        {
          statusCode: 409,
          code: "VEHICLE_RETIRED_FINAL",
        }
      );
    }

    // Kebijakan 2: Kendaraan tidak dapat diaktifkan jika status/riwayat inspeksi menyatakan tidak layak jalan
    if (nextStatus === "active") {
      if (vehicle.inspection_status === "not_roadworthy") {
        throw new VehicleError(
          "Vehicles marked as not_roadworthy cannot be activated",
          {
            statusCode: 409,
            code: "VEHICLE_NOT_ROADWORTHY",
          }
        );
      }

      const latestInspectionResult = await client.query(
        `SELECT condition_status
         FROM vehicle_inspections
         WHERE vehicle_id = $1
         ORDER BY inspection_date DESC, created_at DESC
         LIMIT 1`,
        [vehicle.id]
      );

      if (latestInspectionResult.rows[0]?.condition_status === "not_roadworthy") {
        throw new VehicleError(
          "Vehicles with a latest inspection status of not_roadworthy cannot be activated",
          {
            statusCode: 409,
            code: "VEHICLE_NOT_ROADWORTHY",
          }
        );
      }
    }

    // Kebijakan 3: Kendaraan dengan perjalanan terjadwal/berjalan tidak dapat dinonaktifkan atau di-retired
    if (nextStatus !== "active") {
      const activeTripsResult = await client.query(
        `SELECT id
         FROM trips
         WHERE vehicle_id = $1
           AND status IN ('scheduled', 'in_transit')
         LIMIT 1`,
        [vehicle.id]
      );

      if (activeTripsResult.rows.length > 0) {
        throw new VehicleError(
          "Cannot deactivate or retire a vehicle while it has scheduled or in-transit trips",
          {
            statusCode: 409,
            code: "VEHICLE_HAS_ACTIVE_TRIPS",
          }
        );
      }
    }

    const updatedResult = await client.query(
      `UPDATE vehicles
       SET status = $1
       WHERE id = $2 AND company_id = $3
       RETURNING
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at`,
      [nextStatus, vehicle.id, company.id]
    );

    await client.query("COMMIT");

    return serializeVehicle(updatedResult.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
