import { Router } from "express";
import {
  createProfile,
  getProfile,
  updateProfile,
} from "../controllers/companyController.js";
import {
  createDocument,
  downloadDocument,
  getDocuments,
} from "../controllers/companyDocumentController.js";
import { authenticate, requireRole } from "../middleware/authMiddleware.js";
import { uploadSingleCompanyDocument } from "../middleware/uploadMiddleware.js";

const router = Router();

// Seluruh route di bawah /api/company memerlukan autentikasi
router.use(authenticate);

// Endpoint profil dan dokumen milik Company
router.get("/profile", requireRole("company"), getProfile);
router.post("/profile", requireRole("company"), createProfile);
router.patch("/profile", requireRole("company"), updateProfile);
router.get("/documents", requireRole("company"), getDocuments);
router.post(
  "/documents",
  requireRole("company"),
  uploadSingleCompanyDocument,
  createDocument
);

// Endpoint download/preview aman: hanya Company pemilik atau Super Admin
router.get(
  "/documents/:documentId/file",
  requireRole("company", "super_admin"),
  downloadDocument
);

export default router;
