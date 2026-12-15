import { pipeStoredFileToResponse } from "../config/storage.js";
import { CompanyError } from "../services/companyService.js";
import {
  TripError,
  cancelCompanyTrip,
  createCompanyTrip,
  getAuthorizedTripReportPhoto,
  getCompanyTripById,
  listCompanyTrips,
  publishCompanyTrip,
  updateCompanyTrip,
} from "../services/tripService.js";

function handleTripError(res, error, fallbackMessage) {
  if (error instanceof TripError || error instanceof CompanyError) {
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
 * GET /api/trips
 */
export async function listTrips(req, res) {
  try {
    const data = await listCompanyTrips(req.user.id, {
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
    return handleTripError(res, error, "Failed to load trips");
  }
}

/**
 * POST /api/trips
 */
export async function createTrip(req, res) {
  try {
    const trip = await createCompanyTrip(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Trip draft created successfully",
      data: {
        trip,
      },
    });
  } catch (error) {
    return handleTripError(res, error, "Failed to create trip draft");
  }
}

/**
 * GET /api/trips/:id
 */
export async function getTripDetail(req, res) {
  try {
    const data = await getCompanyTripById(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleTripError(res, error, "Failed to load trip detail");
  }
}

/**
 * PATCH /api/trips/:id
 */
export async function updateTrip(req, res) {
  try {
    const trip = await updateCompanyTrip(req.user.id, req.params.id, req.body);

    return res.status(200).json({
      success: true,
      message: "Trip draft updated successfully",
      data: {
        trip,
      },
    });
  } catch (error) {
    return handleTripError(res, error, "Failed to update trip draft");
  }
}

/**
 * POST /api/trips/:id/publish
 */
export async function publishTrip(req, res) {
  try {
    const result = await publishCompanyTrip(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Trip published successfully",
      data: result,
    });
  } catch (error) {
    return handleTripError(res, error, "Failed to publish trip");
  }
}

/**
 * PATCH /api/trips/:id/cancel
 */
export async function cancelTrip(req, res) {
  try {
    const trip = await cancelCompanyTrip(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Trip cancelled successfully",
      data: {
        trip,
      },
    });
  } catch (error) {
    return handleTripError(res, error, "Failed to cancel trip");
  }
}

/**
 * GET /api/trips/:tripId/reports/:reportId/photo
 * GET /api/driver/trips/:tripId/reports/:reportId/photo
 */
export async function downloadTripReportPhoto(req, res) {
  try {
    const fileInfo = await getAuthorizedTripReportPhoto(
      req.user,
      req.params.tripId,
      req.params.reportId
    );

    const disposition = req.query.download === "1" ? "attachment" : "inline";
    return pipeStoredFileToResponse(
      res,
      {
        stream: fileInfo.stream,
        contentType: fileInfo.contentType,
        disposition,
        downloadFilename: fileInfo.downloadFilename,
      },
      (streamError) =>
        handleTripError(res, streamError, "Failed to load trip report photo")
    );
  } catch (error) {
    return handleTripError(res, error, "Failed to load trip report photo");
  }
}
