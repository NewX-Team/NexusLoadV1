import { Router } from "express";
import { checkDatabaseHealth, DatabaseError } from "../config/database.js";

const router = Router();

/**
 * GET /api/db/health
 * Memeriksa koneksi PostgreSQL dengan menjalankan query sederhana SELECT 1.
 */
router.get("/health", async (req, res) => {
  try {
    const dbStatus = await checkDatabaseHealth();

    return res.status(200).json({
      success: true,
      message: "PostgreSQL database is connected and healthy",
      database: dbStatus,
    });
  } catch (error) {
    if (error instanceof DatabaseError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        error: {
          code: error.code,
        },
      });
    }

    return res.status(503).json({
      success: false,
      message: "PostgreSQL database is unavailable",
      error: {
        code: "DB_UNAVAILABLE",
      },
    });
  }
});

export default router;
