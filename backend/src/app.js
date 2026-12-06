import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import aiRoutes from "./routes/aiRoutes.js";
import dbRoutes from "./routes/dbRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import companyRoutes from "./routes/companyRoutes.js";
import vehicleRoutes from "./routes/vehicleRoutes.js";
import driverRoutes from "./routes/driverRoutes.js";
import tripRoutes from "./routes/tripRoutes.js";
import driverTripRoutes from "./routes/driverTripRoutes.js";
import shipmentRoutes from "./routes/shipmentRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import { getFrontendOrigin } from "./config/auth.js";

/**
 * Membuat dan mengonfigurasi instance aplikasi Express.
 */
export function createApp() {
  const app = express();

  // Middleware
  app.use(
    cors({
      origin: getFrontendOrigin(),
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json());

  // Route utama
  app.get("/", (req, res) => {
    res.json({
      message: "Welcome to Nexus Load Backend!",
      status: "Running",
    });
  });

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({
      success: true,
      message: "Nexus Load Backend is healthy",
    });
  });

  // Integrasi Authentication & Authorization
  app.use("/api/auth", authRoutes);

  // Integrasi Profil Perusahaan & Onboarding
  app.use("/api/company", companyRoutes);

  // Integrasi Manajemen Armada
  app.use("/api/vehicles", vehicleRoutes);

  // Integrasi Manajemen Pengemudi
  app.use("/api/drivers", driverRoutes);

  // Integrasi Trip Management & Trip Reports
  app.use("/api/trips", tripRoutes);
  app.use("/api/driver/trips", driverTripRoutes);

  // Integrasi Shipment Management
  app.use("/api/shipments", shipmentRoutes);

  // Integrasi Booking System
  app.use("/api/bookings", bookingRoutes);

  // Integrasi Super Admin Verification
  app.use("/api/admin", adminRoutes);

  // Integrasi AI Engine
  app.use("/api/ai", aiRoutes);

  // Integrasi Database PostgreSQL
  app.use("/api/db", dbRoutes);

  return app;
}
