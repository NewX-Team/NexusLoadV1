import { CompanyError } from "../services/companyService.js";
import { VehicleError } from "../services/vehicleService.js";
import {
  getCompanyDetailForAdmin,
  listCompaniesForAdmin,
  verifyCompanyByAdmin,
} from "../services/adminCompanyService.js";
import {
  getVehicleInspectionHistoryForAdmin,
  recordVehicleInspectionByAdmin,
} from "../services/vehicleInspectionService.js";

function handleAdminError(res, error, fallbackMessage) {
  if (error instanceof CompanyError || error instanceof VehicleError) {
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
 * GET /api/admin/companies
 */
export async function listCompanies(req, res) {
  try {
    const data = await listCompaniesForAdmin({
      status: req.query.status,
      search: req.query.search,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleAdminError(res, error, "Failed to load companies");
  }
}

/**
 * GET /api/admin/companies/:id
 */
export async function getCompanyDetail(req, res) {
  try {
    const data = await getCompanyDetailForAdmin(req.params.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleAdminError(res, error, "Failed to load company detail");
  }
}

/**
 * PATCH /api/admin/companies/:id/verification
 */
export async function updateCompanyVerification(req, res) {
  try {
    const data = await verifyCompanyByAdmin(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: `Company verification status updated to '${data.company.verification_status}'`,
      data,
    });
  } catch (error) {
    return handleAdminError(res, error, "Failed to update company verification");
  }
}

/**
 * POST /api/admin/vehicles/:vehicleId/inspections
 */
export async function recordVehicleInspection(req, res) {
  try {
    const data = await recordVehicleInspectionByAdmin(
      req.user.id,
      req.params.vehicleId,
      req.body
    );

    return res.status(201).json({
      success: true,
      message: "Vehicle inspection recorded successfully",
      data,
    });
  } catch (error) {
    return handleAdminError(res, error, "Failed to record vehicle inspection");
  }
}

/**
 * GET /api/admin/vehicles/:vehicleId/inspections
 */
export async function listVehicleInspections(req, res) {
  try {
    const data = await getVehicleInspectionHistoryForAdmin(
      req.params.vehicleId
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleAdminError(
      res,
      error,
      "Failed to load vehicle inspection history"
    );
  }
}
