import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDatabasePool } from "../config/database.js";
import { getJwtExpiresIn, getJwtSecret } from "../config/auth.js";

const BCRYPT_SALT_ROUNDS = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Custom error untuk proses autentikasi dan otorisasi.
 */
export class AuthError extends Error {
  constructor(message, { statusCode = 400, code = "AUTH_ERROR", details = null } = {}) {
    super(message);
    this.name = "AuthError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Memastikan field sensitif seperti password_hash tidak pernah keluar dalam respons.
 */
function sanitizeUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    account_type: row.account_type,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Mendaftarkan akun publik baru sebagai akun Company.
 * Driver dan Super Admin tidak dapat didaftarkan melalui registrasi publik.
 */
export async function registerCompanyUser(payload = {}) {
  const { username, email, password, account_type: requestedAccountType } = payload;

  if (requestedAccountType !== undefined && requestedAccountType !== null) {
    const normalizedRequested = String(requestedAccountType).trim().toLowerCase();
    if (normalizedRequested !== "company") {
      throw new AuthError(
        "Public registration is only available for company accounts",
        { statusCode: 403, code: "ACCOUNT_TYPE_NOT_ALLOWED" }
      );
    }
  }

  if (typeof username !== "string" || username.trim().length < 3 || username.trim().length > 50) {
    throw new AuthError("Username must be between 3 and 50 characters", {
      statusCode: 400,
      code: "INVALID_USERNAME",
    });
  }

  const normalizedUsername = username.trim();
  if (/\s/.test(normalizedUsername)) {
    throw new AuthError("Username cannot contain whitespace", {
      statusCode: 400,
      code: "INVALID_USERNAME",
    });
  }

  if (typeof email !== "string") {
    throw new AuthError("Valid email is required", {
      statusCode: 400,
      code: "INVALID_EMAIL",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 255) {
    throw new AuthError("Please provide a valid email address", {
      statusCode: 400,
      code: "INVALID_EMAIL",
    });
  }

  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new AuthError("Password must be between 8 and 128 characters", {
      statusCode: 400,
      code: "INVALID_PASSWORD",
    });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  const pool = getDatabasePool();

  try {
    // account_type selalu ditetapkan menjadi 'company' oleh backend
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'company')
       RETURNING id, username, email, account_type, is_active, created_at, updated_at`,
      [normalizedUsername, normalizedEmail, passwordHash]
    );

    return sanitizeUser(result.rows[0]);
  } catch (error) {
    if (error?.code === "23505") {
      const constraint = error.constraint || "";
      if (constraint.includes("email")) {
        throw new AuthError("Email is already registered", {
          statusCode: 409,
          code: "EMAIL_ALREADY_EXISTS",
        });
      }
      if (constraint.includes("username")) {
        throw new AuthError("Username is already taken", {
          statusCode: 409,
          code: "USERNAME_ALREADY_EXISTS",
        });
      }
      throw new AuthError("Username or email is already registered", {
        statusCode: 409,
        code: "USER_ALREADY_EXISTS",
      });
    }

    throw error;
  }
}

/**
 * Memverifikasi kredensial login (username atau email) dan menghasilkan JWT.
 */
export async function loginUser(payload = {}) {
  const { identifier, password } = payload;

  if (typeof identifier !== "string" || identifier.trim().length === 0) {
    throw new AuthError("Username or email and password are required", {
      statusCode: 400,
      code: "MISSING_CREDENTIALS",
    });
  }

  if (typeof password !== "string" || password.length === 0) {
    throw new AuthError("Username or email and password are required", {
      statusCode: 400,
      code: "MISSING_CREDENTIALS",
    });
  }

  const normalizedIdentifier = identifier.trim();
  const pool = getDatabasePool();

  const result = await pool.query(
    `SELECT id, username, email, password_hash, account_type, is_active, created_at, updated_at
     FROM users
     WHERE LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1)
     LIMIT 1`,
    [normalizedIdentifier]
  );

  const user = result.rows[0];
  if (!user) {
    throw new AuthError("Invalid credentials", {
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
    });
  }

  const isPasswordValid = await bcrypt.compare(password, user.password_hash);
  if (!isPasswordValid) {
    throw new AuthError("Invalid credentials", {
      statusCode: 401,
      code: "INVALID_CREDENTIALS",
    });
  }

  if (!user.is_active) {
    throw new AuthError("Account is inactive. Please contact administrator.", {
      statusCode: 403,
      code: "ACCOUNT_INACTIVE",
    });
  }

  const token = jwt.sign(
    {
      sub: user.id,
      account_type: user.account_type,
    },
    getJwtSecret(),
    { expiresIn: getJwtExpiresIn() }
  );

  return {
    token,
    user: sanitizeUser(user),
  };
}

/**
 * Mengambil data pengguna aktif langsung dari database untuk verifikasi middleware.
 */
export async function findActiveUserById(userId) {
  const pool = getDatabasePool();
  const result = await pool.query(
    `SELECT id, username, email, account_type, is_active, created_at, updated_at
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId]
  );

  const user = result.rows[0];
  if (!user) {
    throw new AuthError("Authentication required", {
      statusCode: 401,
      code: "UNAUTHENTICATED",
    });
  }

  if (!user.is_active) {
    throw new AuthError("Account is inactive", {
      statusCode: 403,
      code: "ACCOUNT_INACTIVE",
    });
  }

  return sanitizeUser(user);
}

/**
 * Mengambil profil lengkap pengguna yang sedang login beserta membership/driver profile jika tersedia.
 */
export async function getAuthenticatedProfile(userId) {
  const user = await findActiveUserById(userId);
  const pool = getDatabasePool();

  if (user.account_type === "company") {
    const membershipResult = await pool.query(
      `SELECT
         cm.id AS membership_id,
         cm.membership_type,
         cm.created_at AS joined_at,
         c.id AS company_id,
         c.name AS company_name,
         c.description,
         c.industry_category,
         c.contact_email,
         c.contact_phone,
         c.address,
         c.verification_status
       FROM company_members cm
       INNER JOIN companies c ON c.id = cm.company_id
       WHERE cm.user_id = $1
       LIMIT 1`,
      [user.id]
    );

    const membership = membershipResult.rows[0] || null;
    const isCompanyProfileCompleted = Boolean(membership);

    return {
      user,
      company_membership: membership,
      profile_completed: isCompanyProfileCompleted,
      profile_status: isCompanyProfileCompleted
        ? "completed"
        : "company_profile_incomplete",
      profile_message: isCompanyProfileCompleted
        ? "Company profile is linked"
        : "Company profile has not been completed yet",
    };
  }

  if (user.account_type === "driver") {
    const driverResult = await pool.query(
      `SELECT
         dp.id AS driver_profile_id,
         dp.company_id,
         c.name AS company_name,
         dp.full_name,
         dp.phone_number,
         dp.license_number,
         dp.license_type,
         TO_CHAR(dp.license_expires_at, 'YYYY-MM-DD') AS license_expires_at
       FROM driver_profiles dp
       INNER JOIN companies c ON c.id = dp.company_id
       WHERE dp.user_id = $1
       LIMIT 1`,
      [user.id]
    );

    const driverProfile = driverResult.rows[0] || null;

    return {
      user,
      driver_profile: driverProfile,
      profile_completed: Boolean(driverProfile),
      profile_status: driverProfile ? "completed" : "driver_profile_incomplete",
    };
  }

  return {
    user,
    profile_completed: true,
    profile_status: "completed",
  };
}
