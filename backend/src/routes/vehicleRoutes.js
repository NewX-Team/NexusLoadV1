import { Router } from "express";
import {
  changeVehicleStatus,
  createVehicle,
  getVehicle,
  listVehicles,
  updateVehicle,
} from "../controllers/vehicleController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

// Seluruh endpoint manajemen armada hanya untuk akun Company yang terautentikasi
router.use(authenticate, requireRole("company"));

router.get("/", listVehicles);
router.post("/", createVehicle);
router.get("/:id", getVehicle);
router.patch("/:id", updateVehicle);
router.patch("/:id/status", changeVehicleStatus);

export default router;
