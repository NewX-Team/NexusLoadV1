import { Router } from "express";
import {
  changePassword,
  login,
  logout,
  me,
  register,
  updateAccount,
} from "../controllers/authController.js";
import { authenticate } from "../middleware/authMiddleware.js";
import {
  accountUpdateRateLimiter,
  loginRateLimiter,
  registerRateLimiter,
} from "../middleware/rateLimitMiddleware.js";

const router = Router();

router.post("/register", registerRateLimiter, register);
router.post("/login", loginRateLimiter, login);
router.post("/logout", logout);
router.get("/me", authenticate, me);
router.patch("/account", authenticate, accountUpdateRateLimiter, updateAccount);
router.patch("/password", authenticate, accountUpdateRateLimiter, changePassword);

export default router;
