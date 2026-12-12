import { Router } from "express";
import {
  getCompanyDetail,
  listCompanies,
  listVehicleInspections,
  recordVehicleInspection,
  updateCompanyVerification,
} from "../controllers/adminController.js";
import { downloadDocument } from "../controllers/companyDocumentController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

// Seluruh endpoint admin hanya untuk Super Admin terautentikasi
router.use(authenticate, requireRole("super_admin"));

router.get("/companies", listCompanies);
router.get("/companies/:id", getCompanyDetail);
router.patch("/companies/:id/verification", updateCompanyVerification);
router.get("/documents/:documentId/file", downloadDocument);
router.get("/vehicles/:vehicleId/inspections", listVehicleInspections);
router.post("/vehicles/:vehicleId/inspections", recordVehicleInspection);

export default router;
