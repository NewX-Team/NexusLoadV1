import {
  createDriverTripReport,
  getDriverTripById,
  listDriverTrips,
} from "../services/driverTripService.js";
import { TripError } from "../services/tripService.js";

function handleDriverTripError(res, error, fallbackMessage) {
  if (error instanceof TripError) {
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
 * GET /api/driver/trips
 */
export async function listMyTrips(req, res) {
  try {
    const data = await listDriverTrips(req.user.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleDriverTripError(res, error, "Failed to load assigned trips");
  }
}

/**
 * GET /api/driver/trips/:id
 */
export async function getMyTripDetail(req, res) {
  try {
    const data = await getDriverTripById(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleDriverTripError(res, error, "Failed to load trip detail");
  }
}

/**
 * POST /api/driver/trips/:id/reports
 */
export async function submitTripReport(req, res) {
  try {
    const result = await createDriverTripReport(req.user.id, req.params.id, {
      reportType: req.body?.report_type,
      reportedLocation: req.body?.reported_location,
      description: req.body?.description,
      photoFile: req.file || null,
    });

    return res.status(201).json({
      success: true,
      message: "Trip report submitted successfully",
      data: result,
    });
  } catch (error) {
    return handleDriverTripError(res, error, "Failed to submit trip report");
  }
}
