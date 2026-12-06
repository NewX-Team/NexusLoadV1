import { CompanyError } from "../services/companyService.js";
import {
  ShipmentError,
  cancelCompanyShipment,
  createCompanyShipment,
  getCompanyShipmentById,
  listCompanyShipments,
  updateCompanyShipment,
} from "../services/shipmentService.js";

function handleShipmentError(res, error, fallbackMessage) {
  if (error instanceof ShipmentError || error instanceof CompanyError) {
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
 * GET /api/shipments
 */
export async function listShipments(req, res) {
  try {
    const data = await listCompanyShipments(req.user.id, {
      status: req.query.status,
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleShipmentError(res, error, "Failed to load shipment requests");
  }
}

/**
 * POST /api/shipments
 */
export async function createShipment(req, res) {
  try {
    const shipment = await createCompanyShipment(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Shipment request created successfully",
      data: {
        shipment,
      },
    });
  } catch (error) {
    return handleShipmentError(res, error, "Failed to create shipment request");
  }
}

/**
 * GET /api/shipments/:id
 */
export async function getShipmentDetail(req, res) {
  try {
    const data = await getCompanyShipmentById(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleShipmentError(res, error, "Failed to load shipment detail");
  }
}

/**
 * PATCH /api/shipments/:id
 */
export async function updateShipment(req, res) {
  try {
    const shipment = await updateCompanyShipment(
      req.user.id,
      req.params.id,
      req.body
    );

    return res.status(200).json({
      success: true,
      message: "Shipment request updated successfully",
      data: {
        shipment,
      },
    });
  } catch (error) {
    return handleShipmentError(res, error, "Failed to update shipment request");
  }
}

/**
 * PATCH /api/shipments/:id/cancel
 */
export async function cancelShipment(req, res) {
  try {
    const shipment = await cancelCompanyShipment(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Shipment request cancelled successfully",
      data: {
        shipment,
      },
    });
  } catch (error) {
    return handleShipmentError(res, error, "Failed to cancel shipment request");
  }
}
