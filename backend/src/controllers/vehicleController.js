import { CompanyError } from "../services/companyService.js";
import {
  VehicleError,
  createCompanyVehicle,
  getCompanyVehicleDetailWithInspections,
  listCompanyVehicles,
  updateCompanyVehicle,
  updateCompanyVehicleStatus,
} from "../services/vehicleService.js";

function handleVehicleError(res, error, fallbackMessage) {
  if (error instanceof VehicleError || error instanceof CompanyError) {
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
 * GET /api/vehicles
 */
export async function listVehicles(req, res) {
  try {
    const data = await listCompanyVehicles(req.user.id, {
      search: req.query.search,
      status: req.query.status,
      vehicle_type: req.query.vehicle_type,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleVehicleError(res, error, "Failed to load vehicles");
  }
}

/**
 * POST /api/vehicles
 */
export async function createVehicle(req, res) {
  try {
    const vehicle = await createCompanyVehicle(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Vehicle registered successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    return handleVehicleError(res, error, "Failed to register vehicle");
  }
}

/**
 * GET /api/vehicles/:id
 */
export async function getVehicle(req, res) {
  try {
    const data = await getCompanyVehicleDetailWithInspections(
      req.user.id,
      req.params.id
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleVehicleError(res, error, "Failed to load vehicle details");
  }
}

/**
 * PATCH /api/vehicles/:id
 */
export async function updateVehicle(req, res) {
  try {
    const vehicle = await updateCompanyVehicle(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: "Vehicle updated successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    return handleVehicleError(res, error, "Failed to update vehicle");
  }
}

/**
 * PATCH /api/vehicles/:id/status
 */
export async function changeVehicleStatus(req, res) {
  try {
    const vehicle = await updateCompanyVehicleStatus(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: "Vehicle operational status updated successfully",
      data: {
        vehicle,
      },
    });
  } catch (error) {
    return handleVehicleError(res, error, "Failed to update vehicle status");
  }
}
