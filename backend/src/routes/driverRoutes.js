import { Router } from "express";
import {
  changeDriverStatus,
  createDriver,
  getDriver,
  listDrivers,
  updateDriver,
} from "../controllers/driverController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

// Seluruh endpoint pengelolaan Driver hanya untuk akun Company terautentikasi
router.use(authenticate, requireRole("company"));

router.get("/", listDrivers);
router.post("/", createDriver);
router.get("/:id", getDriver);
router.patch("/:id", updateDriver);
router.patch("/:id/status", changeDriverStatus);

export default router;
