import { Router } from "express";
import {
  cancelTrip,
  createTrip,
  downloadTripReportPhoto,
  getTripDetail,
  listTrips,
  publishTrip,
  updateTrip,
} from "../controllers/tripController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, requireRole("company"));

router.get("/", listTrips);
router.post("/", createTrip);
router.get("/:id", getTripDetail);
router.patch("/:id", updateTrip);
router.post("/:id/publish", publishTrip);
router.patch("/:id/cancel", cancelTrip);
router.get("/:tripId/reports/:reportId/photo", downloadTripReportPhoto);

export default router;
