import {
  getAuthCookieName,
  getBaseCookieOptions,
  getLoginCookieOptions,
} from "../config/auth.js";
import {
  AuthError,
  changeAuthenticatedPassword,
  getAuthenticatedProfile,
  loginUser,
  registerCompanyUser,
  updateAuthenticatedAccount,
} from "../services/authService.js";

function handleAuthError(res, error, fallbackMessage) {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      error: {
        code: error.code,
      },
    });
  }

  if (error?.code === "AUTH_CONFIG_ERROR") {
    return res.status(500).json({
      success: false,
      message: "Authentication service is misconfigured",
      error: {
        code: "AUTH_CONFIG_ERROR",
      },
    });
  }

  if (error?.code === "DB_CONFIG_MISSING" || error?.code === "DB_CONFIG_INVALID") {
    return res.status(503).json({
      success: false,
      message: error.message,
      error: {
        code: error.code,
      },
    });
  }

  return res.status(500).json({
    success: false,
    message: fallbackMessage,
    error: {
      code: "INTERNAL_SERVER_ERROR",
    },
  });
}

/**
 * POST /api/auth/register
 */
export async function register(req, res) {
  try {
    const user = await registerCompanyUser(req.body);

    return res.status(201).json({
      success: true,
      message: "Company account registered successfully",
      data: {
        user,
      },
    });
  } catch (error) {
    return handleAuthError(res, error, "Failed to register user");
  }
}

/**
 * POST /api/auth/login
 */
export async function login(req, res) {
  try {
    const { token, user } = await loginUser(req.body);

    res.cookie(getAuthCookieName(), token, getLoginCookieOptions());

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user,
      },
    });
  } catch (error) {
    return handleAuthError(res, error, "Failed to login");
  }
}

/**
 * POST /api/auth/logout
 */
export function logout(req, res) {
  res.clearCookie(getAuthCookieName(), getBaseCookieOptions());

  return res.status(200).json({
    success: true,
    message: "Logout successful",
  });
}

/**
 * GET /api/auth/me
 */
export async function me(req, res) {
  try {
    const profile = await getAuthenticatedProfile(req.user.id);

    return res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (error) {
    return handleAuthError(res, error, "Failed to load user profile");
  }
}

/**
 * PATCH /api/auth/account
 */
export async function updateAccount(req, res) {
  try {
    const user = await updateAuthenticatedAccount(req.user.id, req.body);

    return res.status(200).json({
      success: true,
      message: "Account credentials updated successfully",
      data: {
        user,
      },
    });
  } catch (error) {
    return handleAuthError(res, error, "Failed to update account details");
  }
}

/**
 * PATCH /api/auth/password
 */
export async function changePassword(req, res) {
  try {
    const { token, user } = await changeAuthenticatedPassword(
      req.user.id,
      req.body
    );

    res.cookie(getAuthCookieName(), token, getLoginCookieOptions());

    return res.status(200).json({
      success: true,
      message: "Password updated successfully",
      data: {
        user,
      },
    });
  } catch (error) {
    return handleAuthError(res, error, "Failed to change password");
  }
}
