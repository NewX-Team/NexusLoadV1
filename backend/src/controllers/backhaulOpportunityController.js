import { CompanyError } from "../services/companyService.js";
import {
  BackhaulOpportunityError,
  listCompanyBackhaulRecommendations,
  scanBackhaulOpportunities,
  updateBackhaulRecommendationStatus,
} from "../services/backhaulOpportunityService.js";

function handleBackhaulError(res, error, fallbackMessage) {
  if (
    error instanceof BackhaulOpportunityError ||
    error instanceof CompanyError
  ) {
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
 * POST /api/ai/opportunities/backhaul/scan
 */
export async function scanBackhaul(req, res) {
  try {
    const tripId = req.body?.tripId;
    const data = await scanBackhaulOpportunities(req.user.id, { tripId });

    return res.status(200).json({
      success: true,
      message: data.message,
      data,
    });
  } catch (error) {
    return handleBackhaulError(
      res,
      error,
      "Failed to scan backhaul opportunities"
    );
  }
}

/**
 * GET /api/ai/opportunities/backhaul
 */
export async function listBackhaul(req, res) {
  try {
    const data = await listCompanyBackhaulRecommendations(req.user.id, {
      status: req.query.status,
      tripId: req.query.tripId,
      modelVersion: req.query.modelVersion,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleBackhaulError(
      res,
      error,
      "Failed to load backhaul recommendations"
    );
  }
}

/**
 * PATCH /api/ai/opportunities/backhaul/:id/status
 */
export async function updateBackhaulStatus(req, res) {
  try {
    const data = await updateBackhaulRecommendationStatus(
      req.user.id,
      req.params.id,
      req.body?.status
    );

    return res.status(200).json({
      success: true,
      message: "Recommendation status updated successfully",
      data,
    });
  } catch (error) {
    return handleBackhaulError(
      res,
      error,
      "Failed to update recommendation status"
    );
  }
}
