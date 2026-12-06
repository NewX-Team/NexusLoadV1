import { CompanyError } from "../services/companyService.js";
import {
  BookingError,
  acceptCompanyBooking,
  cancelCompanyBooking,
  createBookingRequest,
  getCompanyBookingById,
  listAvailableTripsForShipment,
  listCompanyBookings,
  rejectCompanyBooking,
} from "../services/bookingService.js";

function handleBookingError(res, error, fallbackMessage) {
  if (error instanceof BookingError || error instanceof CompanyError) {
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
 * GET /api/bookings/available-trips?shipmentRequestId=<uuid>
 */
export async function getAvailableTrips(req, res) {
  try {
    const data = await listAvailableTripsForShipment(
      req.user.id,
      req.query.shipmentRequestId
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to find available trips");
  }
}

/**
 * POST /api/bookings
 */
export async function createBooking(req, res) {
  try {
    const booking = await createBookingRequest(req.user.id, req.body);

    return res.status(201).json({
      success: true,
      message: "Booking request created successfully",
      data: {
        booking,
      },
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to create booking request");
  }
}

/**
 * GET /api/bookings
 */
export async function listBookings(req, res) {
  try {
    const data = await listCompanyBookings(req.user.id, {
      role: req.query.role,
      status: req.query.status,
    });

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to load bookings");
  }
}

/**
 * GET /api/bookings/:id
 */
export async function getBookingDetail(req, res) {
  try {
    const data = await getCompanyBookingById(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to load booking detail");
  }
}

/**
 * PATCH /api/bookings/:id/accept
 */
export async function acceptBooking(req, res) {
  try {
    const booking = await acceptCompanyBooking(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Booking accepted successfully",
      data: {
        booking,
      },
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to accept booking");
  }
}

/**
 * PATCH /api/bookings/:id/reject
 */
export async function rejectBooking(req, res) {
  try {
    const booking = await rejectCompanyBooking(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Booking rejected successfully",
      data: {
        booking,
      },
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to reject booking");
  }
}

/**
 * PATCH /api/bookings/:id/cancel
 */
export async function cancelBooking(req, res) {
  try {
    const booking = await cancelCompanyBooking(req.user.id, req.params.id);

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully",
      data: {
        booking,
      },
    });
  } catch (error) {
    return handleBookingError(res, error, "Failed to cancel booking");
  }
}
