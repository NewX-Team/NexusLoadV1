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

function validateUsernameInput(username) {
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

  return normalizedUsername;
}

function validateEmailInput(email) {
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

  return normalizedEmail;
}

function validatePasswordInput(password, fieldLabel = "Password") {
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new AuthError(`${fieldLabel} must be between 8 and 128 characters`, {
      statusCode: 400,
      code: "INVALID_PASSWORD",
    });
  }
}

function mapUniqueConstraintError(error) {
  if (error?.code !== "23505") {
    return null;
  }

  const constraint = error.constraint || "";
  if (constraint.includes("email")) {
    return new AuthError("Email is already registered", {
      statusCode: 409,
      code: "EMAIL_ALREADY_EXISTS",
    });
  }
  if (constraint.includes("username")) {
    return new AuthError("Username is already taken", {
      statusCode: 409,
      code: "USERNAME_ALREADY_EXISTS",
    });
  }
  return new AuthError("Username or email is already registered", {
    statusCode: 409,
    code: "USER_ALREADY_EXISTS",
  });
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

  const normalizedUsername = validateUsernameInput(username);
  const normalizedEmail = validateEmailInput(email);
  validatePasswordInput(password, "Password");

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
    const mapped = mapUniqueConstraintError(error);
    if (mapped) {
      throw mapped;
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

/**
 * Memperbarui username dan/atau email login milik pengguna terautentikasi
 * dengan verifikasi kata sandi saat ini. Tidak memodifikasi companies.contact_email.
 */
export async function updateAuthenticatedAccount(userId, payload = {}) {
  const { username, email, current_password: currentPassword } = payload;

  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    throw new AuthError("Current password is required to confirm account changes", {
      statusCode: 400,
      code: "CURRENT_PASSWORD_REQUIRED",
    });
  }

  const hasUsername = username !== undefined;
  const hasEmail = email !== undefined;

  if (!hasUsername && !hasEmail) {
    throw new AuthError("Provide username or email to update", {
      statusCode: 400,
      code: "NO_ACCOUNT_CHANGES",
    });
  }

  const nextUsername = hasUsername ? validateUsernameInput(username) : undefined;
  const nextEmail = hasEmail ? validateEmailInput(email) : undefined;

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const userRes = await client.query(
      `SELECT id, username, email, password_hash, account_type, is_active, created_at, updated_at
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );

    const existingUser = userRes.rows[0];
    if (!existingUser) {
      throw new AuthError("Authentication required", {
        statusCode: 401,
        code: "UNAUTHENTICATED",
      });
    }

    if (!existingUser.is_active) {
      throw new AuthError("Account is inactive", {
        statusCode: 403,
        code: "ACCOUNT_INACTIVE",
      });
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      existingUser.password_hash
    );
    if (!isPasswordValid) {
      throw new AuthError("Current password is incorrect", {
        statusCode: 401,
        code: "INVALID_CURRENT_PASSWORD",
      });
    }

    const resolvedUsername =
      nextUsername !== undefined ? nextUsername : existingUser.username;
    const resolvedEmail =
      nextEmail !== undefined ? nextEmail : existingUser.email;

    const updatedRes = await client.query(
      `UPDATE users
       SET username = $1,
           email = $2
       WHERE id = $3
       RETURNING id, username, email, account_type, is_active, created_at, updated_at`,
      [resolvedUsername, resolvedEmail, userId]
    );

    await client.query("COMMIT");
    return sanitizeUser(updatedRes.rows[0]);
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof AuthError) {
      throw error;
    }
    const mapped = mapUniqueConstraintError(error);
    if (mapped) {
      throw mapped;
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mengubah kata sandi akun pengguna terautentikasi dengan verifikasi kata sandi lama.
 */
export async function changeAuthenticatedPassword(userId, payload = {}) {
  const {
    current_password: currentPassword,
    new_password: newPassword,
    confirm_password: confirmPassword,
  } = payload;

  if (
    typeof currentPassword !== "string" ||
    currentPassword.length === 0 ||
    typeof newPassword !== "string" ||
    newPassword.length === 0 ||
    typeof confirmPassword !== "string" ||
    confirmPassword.length === 0
  ) {
    throw new AuthError(
      "Current password, new password, and confirmation are required",
      {
        statusCode: 400,
        code: "MISSING_PASSWORD_FIELDS",
      }
    );
  }

  validatePasswordInput(newPassword, "New password");

  if (newPassword !== confirmPassword) {
    throw new AuthError("Password confirmation does not match", {
      statusCode: 400,
      code: "PASSWORD_CONFIRMATION_MISMATCH",
    });
  }

  if (newPassword === currentPassword) {
    throw new AuthError("New password must differ from current password", {
      statusCode: 400,
      code: "PASSWORD_UNCHANGED",
    });
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const userRes = await client.query(
      `SELECT id, username, email, password_hash, account_type, is_active, created_at, updated_at
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId]
    );

    const existingUser = userRes.rows[0];
    if (!existingUser) {
      throw new AuthError("Authentication required", {
        statusCode: 401,
        code: "UNAUTHENTICATED",
      });
    }

    if (!existingUser.is_active) {
      throw new AuthError("Account is inactive", {
        statusCode: 403,
        code: "ACCOUNT_INACTIVE",
      });
    }

    const isCurrentValid = await bcrypt.compare(
      currentPassword,
      existingUser.password_hash
    );
    if (!isCurrentValid) {
      throw new AuthError("Current password is incorrect", {
        statusCode: 401,
        code: "INVALID_CURRENT_PASSWORD",
      });
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    const updatedRes = await client.query(
      `UPDATE users
       SET password_hash = $1
       WHERE id = $2
       RETURNING id, username, email, account_type, is_active, created_at, updated_at`,
      [newHash, userId]
    );

    await client.query("COMMIT");

    const updatedUser = sanitizeUser(updatedRes.rows[0]);
    const token = jwt.sign(
      {
        sub: updatedUser.id,
        account_type: updatedUser.account_type,
      },
      getJwtSecret(),
      { expiresIn: getJwtExpiresIn() }
    );

    return {
      token,
      user: updatedUser,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
