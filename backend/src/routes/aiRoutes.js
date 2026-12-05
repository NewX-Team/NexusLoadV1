import { Router } from "express";
import { AiEngineError, checkAiEngineHealth } from "../services/aiEngineClient.js";

const router = Router();

/**
 * GET /api/ai/health
 * Meneruskan permintaan health check ke AI Engine (GET /api/health pada FastAPI).
 */
router.get("/health", async (req, res) => {
  try {
    const result = await checkAiEngineHealth();

    return res.status(200).json({
      success: true,
      message: "Nexus Load AI Engine is healthy",
      aiEngine: result.data,
    });
  } catch (error) {
    if (error instanceof AiEngineError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        error: {
          code: error.code,
          details: error.details,
        },
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unexpected internal error while contacting AI Engine",
      error: {
        code: "INTERNAL_SERVER_ERROR",
      },
    });
  }
});

export default router;
