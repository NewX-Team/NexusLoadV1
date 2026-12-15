const DEFAULT_JWT_EXPIRES_IN = "1d";
const DEFAULT_AUTH_COOKIE_NAME = "nexus_auth_token";
const DEFAULT_FRONTEND_URL = "http://localhost:3000";
const MIN_JWT_SECRET_LENGTH = 16;

/**
 * Mengambil dan memvalidasi JWT_SECRET dari environment variable.
 * Tidak menyediakan secret fallback agar secret lemah tidak pernah dipakai diam-diam.
 */
export function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();

  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    const error = new Error(
      "Authentication configuration error: JWT_SECRET must be set (minimum 16 characters)"
    );
    error.code = "AUTH_CONFIG_ERROR";
    throw error;
  }

  return secret;
}

/**
 * Mengambil durasi berlaku JWT dari environment variable.
 */
export function getJwtExpiresIn() {
  return process.env.JWT_EXPIRES_IN?.trim() || DEFAULT_JWT_EXPIRES_IN;
}

/**
 * Mengambil nama cookie autentikasi dari environment variable.
 */
export function getAuthCookieName() {
  return process.env.AUTH_COOKIE_NAME?.trim() || DEFAULT_AUTH_COOKIE_NAME;
}

/**
 * Mengambil origin frontend yang diizinkan oleh CORS.
 */
export function getFrontendOrigin() {
  const raw = process.env.FRONTEND_URL?.trim();
  const normalized = (raw || DEFAULT_FRONTEND_URL).replace(/\/+$/, "");

  if (normalized === "*") {
    throw new Error(
      "CORS configuration error: FRONTEND_URL cannot be '*' when credentials are enabled"
    );
  }

  return normalized;
}

/**
 * Mengonversi format durasi sederhana (misal "1d", "12h", "30m", "3600s") ke milidetik.
 */
function parseDurationToMs(duration) {
  if (typeof duration === "number" && Number.isFinite(duration) && duration > 0) {
    return duration * 1000;
  }

  if (typeof duration !== "string") {
    return 24 * 60 * 60 * 1000;
  }

  const trimmed = duration.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }

  const match = trimmed.match(/^(\d+)\s*([smhd])$/i);
  if (!match) {
    return 24 * 60 * 60 * 1000;
  }

  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  return value * multipliers[unit];
}

/**
 * Konfigurasi dasar cookie autentikasi.
 * Harus identik antara login (set) dan logout (clearCookie).
 */
export function getBaseCookieOptions() {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
  };
}

/**
 * Konfigurasi cookie lengkap saat login termasuk maxAge sesuai JWT_EXPIRES_IN.
 */
export function getLoginCookieOptions() {
  return {
    ...getBaseCookieOptions(),
    maxAge: parseDurationToMs(getJwtExpiresIn()),
  };
}
