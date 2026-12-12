import { getDatabasePool } from "../config/database.js";
import { serializeVehicle, VehicleError } from "./vehicleService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export const ALLOWED_INSPECTION_RESULTS = [
  "fit",
  "needs_attention",
  "not_roadworthy",
];

function assertValidVehicleUuid(vehicleId) {
  if (typeof vehicleId !== "string" || !UUID_REGEX.test(vehicleId)) {
    throw new VehicleError("Invalid vehicle ID format", {
      statusCode: 400,
      code: "INVALID_VEHICLE_ID",
    });
  }
}

function formatDateOnlyValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // pg parses PostgreSQL DATE columns as local-midnight Date instances
    const yyyy = value.getFullYear();
    const mm = String(value.getMonth() + 1).padStart(2, "0");
    const dd = String(value.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : str;
}

function parseStrictDateOnly(rawValue, fieldName, errorCode) {
  if (typeof rawValue !== "string") {
    throw new VehicleError(`${fieldName} must be a valid YYYY-MM-DD date`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  const trimmed = rawValue.trim();
  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (!match) {
    throw new VehicleError(`${fieldName} must be a valid YYYY-MM-DD date`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcCheck = new Date(Date.UTC(year, month - 1, day));

  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() + 1 !== month ||
    utcCheck.getUTCDate() !== day
  ) {
    throw new VehicleError(`${fieldName} is not a valid calendar date`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  return trimmed;
}

function validateOptionalText(rawValue, fieldName, errorCode, maxLength = 2000) {
  if (rawValue === undefined || rawValue === null) {
    return null;
  }

  if (typeof rawValue !== "string") {
    throw new VehicleError(`${fieldName} must be a string`, {
      statusCode: 400,
      code: errorCode,
    });
  }

  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.length > maxLength) {
    throw new VehicleError(
      `${fieldName} cannot exceed ${maxLength} characters`,
      {
        statusCode: 400,
        code: errorCode,
      }
    );
  }

  return trimmed;
}

export function sanitizeInspectionRecord(row) {
  return {
    id: row.id,
    vehicle_id: row.vehicle_id,
    inspected_by: row.inspected_by,
    inspected_by_username: row.inspected_by_username || null,
    inspection_date: formatDateOnlyValue(row.inspection_date),
    condition_status: row.condition_status,
    findings: row.findings ?? null,
    recommended_action: row.recommended_action ?? null,
    next_inspection_date: formatDateOnlyValue(row.next_inspection_date),
    created_at: row.created_at,
  };
}

/**
 * Mengambil seluruh riwayat inspeksi kendaraan terurut dari inspeksi terbaru.
 */
export async function listVehicleInspectionsByVehicleId(poolOrClient, vehicleId) {
  const res = await poolOrClient.query(
    `SELECT
       vi.id,
       vi.vehicle_id,
       vi.inspected_by,
       u.username AS inspected_by_username,
       vi.inspection_date,
       vi.condition_status,
       vi.findings,
       vi.recommended_action,
       vi.next_inspection_date,
       vi.created_at
     FROM vehicle_inspections vi
     LEFT JOIN users u ON u.id = vi.inspected_by
     WHERE vi.vehicle_id = $1
     ORDER BY vi.inspection_date DESC, vi.created_at DESC`,
    [vehicleId]
  );

  return res.rows.map(sanitizeInspectionRecord);
}

/**
 * Mengambil seluruh kendaraan milik perusahaan beserta ringkasan inspeksi terbaru (tanpa N+1).
 */
export async function listCompanyVehiclesWithLatestInspectionForAdmin(companyId) {
  const pool = getDatabasePool();
  const res = await pool.query(
    `SELECT
       v.id,
       v.company_id,
       v.plate_number,
       v.vehicle_type,
       v.max_weight_kg,
       v.max_volume_m3,
       v.allowed_cargo_types,
       v.status,
       v.inspection_status,
       v.created_at,
       v.updated_at,
       COALESCE(cnt.inspections_count, 0)::int AS inspections_count,
       latest.id AS latest_inspection_id,
       latest.inspection_date AS latest_inspection_date,
       latest.condition_status AS latest_condition_status,
       latest.findings AS latest_findings,
       latest.recommended_action AS latest_recommended_action,
       latest.next_inspection_date AS latest_next_inspection_date,
       latest.inspected_by_username AS latest_inspected_by_username,
       latest.created_at AS latest_inspection_created_at
     FROM vehicles v
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS inspections_count
       FROM vehicle_inspections vi_cnt
       WHERE vi_cnt.vehicle_id = v.id
     ) cnt ON TRUE
     LEFT JOIN LATERAL (
       SELECT
         vi.id,
         vi.inspection_date,
         vi.condition_status,
         vi.findings,
         vi.recommended_action,
         vi.next_inspection_date,
         vi.created_at,
         u.username AS inspected_by_username
       FROM vehicle_inspections vi
       LEFT JOIN users u ON u.id = vi.inspected_by
       WHERE vi.vehicle_id = v.id
       ORDER BY vi.inspection_date DESC, vi.created_at DESC
       LIMIT 1
     ) latest ON TRUE
     WHERE v.company_id = $1
     ORDER BY v.created_at DESC`,
    [companyId]
  );

  return res.rows.map((row) => ({
    ...serializeVehicle(row),
    inspections_count: row.inspections_count ?? 0,
    latest_inspection: row.latest_inspection_id
      ? {
          id: row.latest_inspection_id,
          inspection_date: formatDateOnlyValue(row.latest_inspection_date),
          condition_status: row.latest_condition_status,
          findings: row.latest_findings ?? null,
          recommended_action: row.latest_recommended_action ?? null,
          next_inspection_date: formatDateOnlyValue(
            row.latest_next_inspection_date
          ),
          inspected_by_username: row.latest_inspected_by_username || null,
          created_at: row.latest_inspection_created_at,
        }
      : null,
  }));
}

/**
 * Mencatat hasil inspeksi resmi oleh Super Admin secara atomik:
 * 1. Mengunci baris kendaraan (FOR UPDATE)
 * 2. Menyimpan record ke vehicle_inspections dengan inspected_by = adminUserId
 * 3. Memperbarui vehicles.inspection_status = condition_status
 *
 * Catatan perilaku not_roadworthy:
 * Status operasional vehicles.status tetap terpisah sesuai desain skema, namun
 * vehicles.inspection_status='not_roadworthy' otomatis memblokir publikasi trip baru,
 * backhaul scanning, dan pengaktifan kembali status kendaraan menjadi 'active'.
 */
export async function recordVehicleInspectionByAdmin(
  adminUserId,
  vehicleId,
  payload = {},
  options = {}
) {
  assertValidVehicleUuid(vehicleId);

  const conditionStatus =
    typeof payload.condition_status === "string"
      ? payload.condition_status.trim()
      : "";

  if (!ALLOWED_INSPECTION_RESULTS.includes(conditionStatus)) {
    throw new VehicleError(
      `condition_status must be one of: ${ALLOWED_INSPECTION_RESULTS.join(", ")}`,
      {
        statusCode: 400,
        code: "INVALID_INSPECTION_CONDITION",
      }
    );
  }

  const inspectionDate = parseStrictDateOnly(
    payload.inspection_date,
    "inspection_date",
    "INVALID_INSPECTION_DATE"
  );

  let nextInspectionDate = null;
  if (
    payload.next_inspection_date !== undefined &&
    payload.next_inspection_date !== null &&
    String(payload.next_inspection_date).trim() !== ""
  ) {
    nextInspectionDate = parseStrictDateOnly(
      payload.next_inspection_date,
      "next_inspection_date",
      "INVALID_NEXT_INSPECTION_DATE"
    );

    if (nextInspectionDate < inspectionDate) {
      throw new VehicleError(
        "next_inspection_date cannot be earlier than inspection_date",
        {
          statusCode: 400,
          code: "INVALID_NEXT_INSPECTION_DATE",
        }
      );
    }
  }

  const findings = validateOptionalText(
    payload.findings,
    "findings",
    "INVALID_INSPECTION_FINDINGS"
  );
  const recommendedAction = validateOptionalText(
    payload.recommended_action,
    "recommended_action",
    "INVALID_RECOMMENDED_ACTION"
  );

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const vehicleRes = await client.query(
      `SELECT
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at
       FROM vehicles
       WHERE id = $1
       FOR UPDATE`,
      [vehicleId]
    );

    const vehicle = vehicleRes.rows[0];
    if (!vehicle) {
      throw new VehicleError("Vehicle not found", {
        statusCode: 404,
        code: "VEHICLE_NOT_FOUND",
      });
    }

    const activeTripsRes = await client.query(
      `SELECT COUNT(*)::int AS active_trips_count
       FROM trips
       WHERE vehicle_id = $1
         AND status IN ('scheduled', 'in_transit')`,
      [vehicleId]
    );
    const activeTripsCount = activeTripsRes.rows[0]?.active_trips_count ?? 0;

    // Abaikan inspected_by dari body request; selalu gunakan req.user.id yang terautentikasi
    const insertRes = await client.query(
      `INSERT INTO vehicle_inspections (
         vehicle_id,
         inspected_by,
         inspection_date,
         condition_status,
         findings,
         recommended_action,
         next_inspection_date
       )
       VALUES ($1, $2, $3::date, $4, $5, $6, $7::date)
       RETURNING
         id, vehicle_id, inspected_by, inspection_date, condition_status,
         findings, recommended_action, next_inspection_date, created_at`,
      [
        vehicleId,
        adminUserId,
        inspectionDate,
        conditionStatus,
        findings,
        recommendedAction,
        nextInspectionDate,
      ]
    );

    if (typeof options._beforeVehicleUpdateHook === "function") {
      await options._beforeVehicleUpdateHook({
        client,
        vehicle,
        insertedInspection: insertRes.rows[0],
      });
    }

    const updateVehicleRes = await client.query(
      `UPDATE vehicles
       SET inspection_status = $1
       WHERE id = $2
       RETURNING
         id, company_id, plate_number, vehicle_type,
         max_weight_kg, max_volume_m3, allowed_cargo_types,
         status, inspection_status, created_at, updated_at`,
      [conditionStatus, vehicleId]
    );

    const inspectorRes = await client.query(
      `SELECT username FROM users WHERE id = $1 LIMIT 1`,
      [adminUserId]
    );

    await client.query("COMMIT");

    const updatedVehicle = serializeVehicle(updateVehicleRes.rows[0]);
    const savedInspection = sanitizeInspectionRecord({
      ...insertRes.rows[0],
      inspected_by_username: inspectorRes.rows[0]?.username || null,
    });

    return {
      inspection: savedInspection,
      vehicle: updatedVehicle,
      active_trips_count: activeTripsCount,
      operational_status_note:
        conditionStatus === "not_roadworthy"
          ? "Vehicle marked 'not_roadworthy': blocked from publishing new trips, backhaul scans, and operational reactivation."
          : null,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mengambil detail kendaraan dan seluruh riwayat inspeksi untuk Super Admin.
 */
export async function getVehicleInspectionHistoryForAdmin(vehicleId) {
  assertValidVehicleUuid(vehicleId);
  const pool = getDatabasePool();

  const [vehicleRes, inspections] = await Promise.all([
    pool.query(
      `SELECT
         v.id, v.company_id, v.plate_number, v.vehicle_type,
         v.max_weight_kg, v.max_volume_m3, v.allowed_cargo_types,
         v.status, v.inspection_status, v.created_at, v.updated_at,
         c.name AS company_name
       FROM vehicles v
       INNER JOIN companies c ON c.id = v.company_id
       WHERE v.id = $1
       LIMIT 1`,
      [vehicleId]
    ),
    listVehicleInspectionsByVehicleId(pool, vehicleId),
  ]);

  if (vehicleRes.rows.length === 0) {
    throw new VehicleError("Vehicle not found", {
      statusCode: 404,
      code: "VEHICLE_NOT_FOUND",
    });
  }

  return {
    vehicle: {
      ...serializeVehicle(vehicleRes.rows[0]),
      company_name: vehicleRes.rows[0].company_name,
    },
    inspections,
  };
}
