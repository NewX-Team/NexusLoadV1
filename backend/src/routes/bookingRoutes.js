import { Router } from "express";
import {
  acceptBooking,
  cancelBooking,
  createBooking,
  getAvailableTrips,
  getBookingDetail,
  listBookings,
  rejectBooking,
} from "../controllers/bookingController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, requireRole("company"));

router.get("/available-trips", getAvailableTrips);
router.get("/", listBookings);
router.post("/", createBooking);
router.get("/:id", getBookingDetail);
router.patch("/:id/accept", acceptBooking);
router.patch("/:id/reject", rejectBooking);
router.patch("/:id/cancel", cancelBooking);

export default router;
