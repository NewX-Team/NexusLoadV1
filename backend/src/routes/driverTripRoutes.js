import { Router } from "express";
import {
  getMyTripDetail,
  listMyTrips,
  submitTripReport,
} from "../controllers/driverTripController.js";
import { downloadTripReportPhoto } from "../controllers/tripController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";
import { uploadOptionalTripReportPhoto } from "../middleware/uploadMiddleware.js";

const router = Router();

router.use(authenticate, requireRole("driver"));

router.get("/", listMyTrips);
router.get("/:id", getMyTripDetail);
router.post("/:id/reports", uploadOptionalTripReportPhoto, submitTripReport);
router.get("/:tripId/reports/:reportId/photo", downloadTripReportPhoto);

export default router;
