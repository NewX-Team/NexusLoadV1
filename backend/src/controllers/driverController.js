import { CompanyError } from "../services/companyService.js";
import {
  DriverError,
  createCompanyDriver,
  getCompanyDriverById,
  listCompanyDrivers,
  updateCompanyDriver,
  updateCompanyDriverStatus,
} from "../services/driverService.js";

function handleDriverError(res, error, fallbackMessage) {
  if (error instanceof DriverError || error instanceof CompanyError) {
    return res.status(error.statusCode).json({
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
 * GET /api/drivers
 */
export async function listDrivers(req, res) {
  try {
    const data = await listCompanyDrivers(req.user.id, {
      search: req.query.search,
      status: req.query.status,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleDriverError(res, error, "Failed to load drivers");
  }
}

/**
 * POST /api/drivers
 */
export async function createDriver(req, res) {
  try {
    const driver = await createCompanyDriver(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Driver account created successfully",
      data: {
        driver,
      },
    });
  } catch (error) {
    return handleDriverError(res, error, "Failed to create driver account");
  }
}

/**
 * GET /api/drivers/:id
 */
export async function getDriver(req, res) {
  try {
    const driver = await getCompanyDriverById(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      data: {
        driver,
      },
    });
  } catch (error) {
    return handleDriverError(res, error, "Failed to load driver details");
  }
}

/**
 * PATCH /api/drivers/:id
 */
export async function updateDriver(req, res) {
  try {
    const driver = await updateCompanyDriver(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: "Driver profile updated successfully",
      data: {
        driver,
      },
    });
  } catch (error) {
    return handleDriverError(res, error, "Failed to update driver profile");
  }
}

/**
 * PATCH /api/drivers/:id/status
 */
export async function changeDriverStatus(req, res) {
  try {
    const driver = await updateCompanyDriverStatus(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: `Driver account status updated to '${driver.is_active ? "active" : "inactive"}'`,
      data: {
        driver,
      },
    });
  } catch (error) {
    return handleDriverError(res, error, "Failed to update driver status");
  }
}
