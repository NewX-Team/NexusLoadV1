import { Router } from "express";
import { login, logout, me, register } from "../controllers/authController.js";
import { authenticate } from "../middleware/authMiddleware.js";
import {
  loginRateLimiter,
  registerRateLimiter,
} from "../middleware/rateLimitMiddleware.js";

const router = Router();

router.post("/register", registerRateLimiter, register);
router.post("/login", loginRateLimiter, login);
router.post("/logout", logout);
router.get("/me", authenticate, me);

export default router;
