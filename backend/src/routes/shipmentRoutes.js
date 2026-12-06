import { Router } from "express";
import {
  cancelShipment,
  createShipment,
  getShipmentDetail,
  listShipments,
  updateShipment,
} from "../controllers/shipmentController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

router.use(authenticate, requireRole("company"));

router.get("/", listShipments);
router.post("/", createShipment);
router.get("/:id", getShipmentDetail);
router.patch("/:id", updateShipment);
router.patch("/:id/cancel", cancelShipment);

export default router;
