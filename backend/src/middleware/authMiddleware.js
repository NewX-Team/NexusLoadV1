import jwt from "jsonwebtoken";
import { getAuthCookieName, getJwtSecret } from "../config/auth.js";
import { AuthError, findActiveUserById } from "../services/authService.js";

/**
 * Middleware untuk memverifikasi JWT dari HttpOnly cookie
 * dan memastikan pengguna masih ada serta aktif di database.
 */
export async function authenticate(req, res, next) {
  try {
    const cookieName = getAuthCookieName();
    const token = req.cookies?.[cookieName];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
        error: { code: "UNAUTHENTICATED" },
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token",
        error: { code: "INVALID_TOKEN" },
      });
    }

    if (!decoded?.sub) {
      return res.status(401).json({
        success: false,
        message: "Invalid authentication token payload",
        error: { code: "INVALID_TOKEN" },
      });
    }

    // Selalu verifikasi data pengguna terbaru dari database (bukan hanya dari claim JWT)
    const activeUser = await findActiveUserById(decoded.sub);
    req.user = activeUser;

    return next();
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        error: { code: error.code },
      });
    }

    if (error?.code === "AUTH_CONFIG_ERROR") {
      return res.status(500).json({
        success: false,
        message: "Authentication service is misconfigured",
        error: { code: "AUTH_CONFIG_ERROR" },
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to authenticate request",
      error: { code: "AUTHENTICATION_FAILED" },
    });
  }
}

/**
 * Middleware factory untuk membatasi akses berdasarkan account_type aktual dari database.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
        error: { code: "UNAUTHENTICATED" },
      });
    }

    if (!allowedRoles.includes(req.user.account_type)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource",
        error: { code: "FORBIDDEN" },
      });
    }

    return next();
  };
}
