import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import aiRoutes from "./routes/aiRoutes.js";
import dbRoutes from "./routes/dbRoutes.js";
import authRoutes from "./routes/authRoutes.js";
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

  // Integrasi AI Engine
  app.use("/api/ai", aiRoutes);

  // Integrasi Database PostgreSQL
  app.use("/api/db", dbRoutes);

  return app;
}
