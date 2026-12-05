import bcrypt from "bcryptjs";
import { getDatabasePool } from "../config/database.js";
import { getCompanyProfileByUserId } from "./companyService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{6,30}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const BCRYPT_SALT_ROUNDS = 12;

export const ALLOWED_LICENSE_TYPES = [
  "A",
  "B1",
  "B1_UMUM",
  "B2",
  "B2_UMUM",
  "OTHER",
];

export const ALLOWED_DRIVER_STATUSES = ["active", "inactive"];

/**
 * Custom error untuk proses manajemen pengemudi.
 */
export class DriverError extends Error {
  constructor(message, { statusCode = 400, code = "DRIVER_ERROR", details = null } = {}) {
    super(message);
    this.name = "DriverError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function assertValidUuid(id) {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new DriverError("Invalid driver ID format", {
      statusCode: 400,
      code: "INVALID_DRIVER_ID",
    });
  }
}

function formatDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function serializeDriver(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    company_id: row.company_id,
    username: row.username,
    email: row.email,
    is_active: row.is_active,
    full_name: row.full_name,
    phone_number: row.phone_number,
    license_number: row.license_number,
    license_type: row.license_type,
    license_expires_at: formatDateOnly(row.license_expires_at),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Memastikan user Company yang login memiliki profil perusahaan yang sudah verified.
 */
async function resolveVerifiedCompanyForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);

  if (!profile) {
    throw new DriverError(
      "Company profile must be completed before managing drivers",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }

  if (profile.company.verification_status !== "verified") {
    throw new DriverError(
      "Company must be verified by Super Admin before managing drivers",
      {
        statusCode: 403,
        code: "COMPANY_NOT_VERIFIED",
      }
    );
  }

  return profile.company;
}

function validateUsername(username) {
  if (typeof username !== "string") {
    throw new DriverError("Username is required", {
      statusCode: 400,
      code: "INVALID_USERNAME",
    });
  }

  const normalized = username.trim();
  if (normalized.length < 3 || normalized.length > 50 || /\s/.test(normalized)) {
    throw new DriverError(
      "Username must be 3 to 50 characters without whitespace",
      {
        statusCode: 400,
        code: "INVALID_USERNAME",
      }
    );
  }

  return normalized;
}

function validateEmail(email) {
  if (typeof email !== "string") {
    throw new DriverError("Valid email is required", {
      statusCode: 400,
      code: "INVALID_EMAIL",
    });
  }

  const normalized = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalized) || normalized.length > 255) {
    throw new DriverError("Please provide a valid email address", {
      statusCode: 400,
      code: "INVALID_EMAIL",
    });
  }

  return normalized;
}

function validateInitialPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new DriverError(
      "Initial password must be between 8 and 128 characters",
      {
        statusCode: 400,
        code: "INVALID_PASSWORD",
      }
    );
  }

  return password;
}

function validateFullName(fullName) {
  if (typeof fullName !== "string") {
    throw new DriverError("Full name is required", {
      statusCode: 400,
      code: "INVALID_FULL_NAME",
    });
  }

  const normalized = fullName.trim();
  if (normalized.length < 2 || normalized.length > 150) {
    throw new DriverError("Full name must be between 2 and 150 characters", {
      statusCode: 400,
      code: "INVALID_FULL_NAME",
    });
  }

  return normalized;
}

function validatePhoneNumber(phoneNumber) {
  if (typeof phoneNumber !== "string") {
    throw new DriverError("Phone number is required", {
      statusCode: 400,
      code: "INVALID_PHONE_NUMBER",
    });
  }

  const normalized = phoneNumber.trim();
  const digitCount = normalized.replace(/\D/g, "").length;
  if (!PHONE_REGEX.test(normalized) || digitCount < 6) {
    throw new DriverError("Please provide a valid phone number", {
      statusCode: 400,
      code: "INVALID_PHONE_NUMBER",
    });
  }

  return normalized;
}

function validateLicenseNumber(licenseNumber) {
  if (typeof licenseNumber !== "string") {
    throw new DriverError("License number is required", {
      statusCode: 400,
      code: "INVALID_LICENSE_NUMBER",
    });
  }

  const normalized = licenseNumber.trim().replace(/\s+/g, " ").toUpperCase();
  if (normalized.length < 4 || normalized.length > 50) {
    throw new DriverError(
      "License number must be between 4 and 50 characters",
      {
        statusCode: 400,
        code: "INVALID_LICENSE_NUMBER",
      }
    );
  }

  return normalized;
}

function validateLicenseType(licenseType) {
  if (typeof licenseType !== "string") {
    throw new DriverError("License type is required", {
      statusCode: 400,
      code: "INVALID_LICENSE_TYPE",
    });
  }

  const normalized = licenseType.trim().toUpperCase();
  if (!ALLOWED_LICENSE_TYPES.includes(normalized)) {
    throw new DriverError(
      `Invalid license_type. Allowed values: ${ALLOWED_LICENSE_TYPES.join(", ")}`,
      {
        statusCode: 400,
        code: "INVALID_LICENSE_TYPE",
      }
    );
  }

  return normalized;
}

function validateLicenseExpiresAt(dateValue) {
  if (typeof dateValue !== "string" || !DATE_REGEX.test(dateValue.trim())) {
    throw new DriverError("license_expires_at must use YYYY-MM-DD format", {
      statusCode: 400,
      code: "INVALID_LICENSE_EXPIRY",
    });
  }

  const trimmed = dateValue.trim();
  const [year, month, day] = trimmed.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new DriverError("license_expires_at is not a valid calendar date", {
      statusCode: 400,
      code: "INVALID_LICENSE_EXPIRY",
    });
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  if (trimmed < todayStr) {
    throw new DriverError("Driver license cannot already be expired", {
      statusCode: 400,
      code: "LICENSE_ALREADY_EXPIRED",
    });
  }

  return trimmed;
}

function rejectProtectedDriverFields(payload = {}) {
  if (payload.user_id !== undefined) {
    throw new DriverError("user_id cannot be specified or modified", {
      statusCode: 403,
      code: "PROTECTED_FIELD_RESTRICTED",
    });
  }

  if (payload.company_id !== undefined) {
    throw new DriverError("company_id cannot be specified or modified", {
      statusCode: 403,
      code: "PROTECTED_FIELD_RESTRICTED",
    });
  }

  if (payload.account_type !== undefined) {
    throw new DriverError("account_type cannot be specified or modified", {
      statusCode: 403,
      code: "PROTECTED_FIELD_RESTRICTED",
    });
  }
}

/**
 * Menampilkan seluruh pengemudi milik perusahaan verified yang sedang login.
 */
export async function listCompanyDrivers(userId, filters = {}) {
  const company = await resolveVerifiedCompanyForUser(userId);
  const pool = getDatabasePool();

  const conditions = ["dp.company_id = $1"];
  const params = [company.id];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim().toLowerCase();
    if (!ALLOWED_DRIVER_STATUSES.includes(statusFilter)) {
      throw new DriverError("Invalid driver status filter (use active or inactive)", {
        statusCode: 400,
        code: "INVALID_DRIVER_STATUS",
      });
    }
    params.push(statusFilter === "active");
    conditions.push(`u.is_active = $${params.length}`);
  }

  if (typeof filters.search === "string" && filters.search.trim().length > 0) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(
      `(dp.full_name ILIKE $${params.length} OR dp.license_number ILIKE $${params.length})`
    );
  }

  const whereClause = conditions.join(" AND ");

  const [listResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT
         dp.id,
         dp.user_id,
         dp.company_id,
         u.username,
         u.email,
         u.is_active,
         dp.full_name,
         dp.phone_number,
         dp.license_number,
         dp.license_type,
         TO_CHAR(dp.license_expires_at, 'YYYY-MM-DD') AS license_expires_at,
         dp.created_at,
         dp.updated_at
       FROM driver_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE ${whereClause}
       ORDER BY dp.created_at DESC`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE u.is_active = TRUE)::int AS active,
         COUNT(*) FILTER (WHERE u.is_active = FALSE)::int AS inactive
       FROM driver_profiles dp
       INNER JOIN users u ON u.id = dp.user_id
       WHERE dp.company_id = $1`,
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
    drivers: listResult.rows.map(serializeDriver),
  };
}

/**
 * Membuat akun Driver baru (tabel users + driver_profiles) dalam satu transaksi PostgreSQL.
 */
export async function createCompanyDriver(userId, payload = {}) {
  const company = await resolveVerifiedCompanyForUser(userId);
  rejectProtectedDriverFields(payload);

  const username = validateUsername(payload.username);
  const email = validateEmail(payload.email);
  const initialPassword = validateInitialPassword(payload.initial_password);
  const fullName = validateFullName(payload.full_name);
  const phoneNumber = validatePhoneNumber(payload.phone_number);
  const licenseNumber = validateLicenseNumber(payload.license_number);
  const licenseType = validateLicenseType(payload.license_type);
  const licenseExpiresAt = validateLicenseExpiresAt(payload.license_expires_at);

  const passwordHash = await bcrypt.hash(initialPassword, BCRYPT_SALT_ROUNDS);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const userRes = await client.query(
      `INSERT INTO users (username, email, password_hash, account_type, is_active)
       VALUES ($1, $2, $3, 'driver', TRUE)
       RETURNING id, username, email, account_type, is_active`,
      [username, email, passwordHash]
    );
    const createdUser = userRes.rows[0];

    const profileRes = await client.query(
      `INSERT INTO driver_profiles (
         user_id,
         company_id,
         full_name,
         phone_number,
         license_number,
         license_type,
         license_expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING
         id, user_id, company_id, full_name, phone_number,
         license_number, license_type,
         TO_CHAR(license_expires_at, 'YYYY-MM-DD') AS license_expires_at,
         created_at, updated_at`,
      [
        createdUser.id,
        company.id,
        fullName,
        phoneNumber,
        licenseNumber,
        licenseType,
        licenseExpiresAt,
      ]
    );

    await client.query("COMMIT");

    const profile = profileRes.rows[0];
    return serializeDriver({
      ...profile,
      username: createdUser.username,
      email: createdUser.email,
      is_active: createdUser.is_active,
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (error?.code === "23505") {
      const constraint = error.constraint || "";
      if (constraint.includes("email")) {
        throw new DriverError("Email is already registered", {
          statusCode: 409,
          code: "EMAIL_ALREADY_EXISTS",
        });
      }
      if (constraint.includes("username")) {
        throw new DriverError("Username is already taken", {
          statusCode: 409,
          code: "USERNAME_ALREADY_EXISTS",
        });
      }
      if (constraint.includes("license_number")) {
        throw new DriverError("Driver license number is already registered", {
          statusCode: 409,
          code: "LICENSE_NUMBER_ALREADY_EXISTS",
        });
      }
      throw new DriverError("Driver account or license already exists", {
        statusCode: 409,
        code: "DRIVER_DUPLICATE",
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mengambil detail satu pengemudi milik perusahaan verified yang login.
 */
export async function getCompanyDriverById(userId, driverId) {
  assertValidUuid(driverId);
  const company = await resolveVerifiedCompanyForUser(userId);
  const pool = getDatabasePool();

  const result = await pool.query(
    `SELECT
       dp.id,
       dp.user_id,
       dp.company_id,
       u.username,
       u.email,
       u.is_active,
       dp.full_name,
       dp.phone_number,
       dp.license_number,
       dp.license_type,
       TO_CHAR(dp.license_expires_at, 'YYYY-MM-DD') AS license_expires_at,
       dp.created_at,
       dp.updated_at
     FROM driver_profiles dp
     INNER JOIN users u ON u.id = dp.user_id
     WHERE dp.id = $1 AND dp.company_id = $2
     LIMIT 1`,
    [driverId, company.id]
  );

  if (result.rows.length === 0) {
    throw new DriverError("Driver not found", {
      statusCode: 404,
      code: "DRIVER_NOT_FOUND",
    });
  }

  return serializeDriver(result.rows[0]);
}

/**
 * Memperbarui informasi profil pengemudi milik perusahaan verified yang login.
 */
export async function updateCompanyDriver(userId, driverId, payload = {}) {
  assertValidUuid(driverId);
  const company = await resolveVerifiedCompanyForUser(userId);
  rejectProtectedDriverFields(payload);

  if (payload.status !== undefined || payload.is_active !== undefined) {
    throw new DriverError(
      "Use PATCH /api/drivers/:id/status to change driver account status",
      {
        statusCode: 400,
        code: "USE_STATUS_ENDPOINT",
      }
    );
  }

  const updates = [];
  const params = [];

  if (payload.full_name !== undefined) {
    params.push(validateFullName(payload.full_name));
    updates.push(`full_name = $${params.length}`);
  }

  if (payload.phone_number !== undefined) {
    params.push(validatePhoneNumber(payload.phone_number));
    updates.push(`phone_number = $${params.length}`);
  }

  if (payload.license_number !== undefined) {
    params.push(validateLicenseNumber(payload.license_number));
    updates.push(`license_number = $${params.length}`);
  }

  if (payload.license_type !== undefined) {
    params.push(validateLicenseType(payload.license_type));
    updates.push(`license_type = $${params.length}`);
  }

  if (payload.license_expires_at !== undefined) {
    params.push(validateLicenseExpiresAt(payload.license_expires_at));
    updates.push(`license_expires_at = $${params.length}`);
  }

  if (updates.length === 0) {
    throw new DriverError("No valid driver profile fields provided for update", {
      statusCode: 400,
      code: "NO_UPDATE_FIELDS",
    });
  }

  params.push(driverId, company.id);
  const pool = getDatabasePool();

  try {
    const updatedRes = await pool.query(
      `UPDATE driver_profiles
       SET ${updates.join(", ")}
       WHERE id = $${params.length - 1} AND company_id = $${params.length}
       RETURNING id`,
      params
    );

    if (updatedRes.rows.length === 0) {
      throw new DriverError("Driver not found", {
        statusCode: 404,
        code: "DRIVER_NOT_FOUND",
      });
    }

    return getCompanyDriverById(userId, driverId);
  } catch (error) {
    if (error instanceof DriverError) {
      throw error;
    }

    if (error?.code === "23505") {
      throw new DriverError("Driver license number is already registered", {
        statusCode: 409,
        code: "LICENSE_NUMBER_ALREADY_EXISTS",
      });
    }

    throw error;
  }
}

/**
 * Mengaktifkan atau menonaktifkan akun Driver (users.is_active).
 */
export async function updateCompanyDriverStatus(userId, driverId, payload = {}) {
  assertValidUuid(driverId);
  const company = await resolveVerifiedCompanyForUser(userId);
  rejectProtectedDriverFields(payload);

  const nextStatus =
    typeof payload.status === "string" ? payload.status.trim().toLowerCase() : "";

  if (!ALLOWED_DRIVER_STATUSES.includes(nextStatus)) {
    throw new DriverError("Invalid status. Allowed values: active, inactive", {
      statusCode: 400,
      code: "INVALID_DRIVER_STATUS",
    });
  }

  const nextIsActive = nextStatus === "active";
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const driverRes = await client.query(
      `SELECT id, user_id
       FROM driver_profiles
       WHERE id = $1 AND company_id = $2
       FOR UPDATE`,
      [driverId, company.id]
    );

    const driverRow = driverRes.rows[0];
    if (!driverRow) {
      throw new DriverError("Driver not found", {
        statusCode: 404,
        code: "DRIVER_NOT_FOUND",
      });
    }

    if (!nextIsActive) {
      const activeTripCheck = await client.query(
        `SELECT id
         FROM trips
         WHERE driver_user_id = $1
           AND status IN ('scheduled', 'in_transit')
         LIMIT 1`,
        [driverRow.user_id]
      );

      if (activeTripCheck.rows.length > 0) {
        throw new DriverError(
          "Cannot deactivate a driver assigned to scheduled or in-transit trips",
          {
            statusCode: 409,
            code: "DRIVER_HAS_ACTIVE_TRIPS",
          }
        );
      }
    }

    await client.query(
      `UPDATE users
       SET is_active = $1
       WHERE id = $2`,
      [nextIsActive, driverRow.user_id]
    );

    await client.query("COMMIT");

    return getCompanyDriverById(userId, driverId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
