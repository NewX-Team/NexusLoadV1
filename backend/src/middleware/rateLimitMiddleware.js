import rateLimit from "express-rate-limit";

function createAuthRateLimiter({ maxRequests, message }) {
  const configuredMax = Number(process.env.AUTH_RATE_LIMIT_MAX);
  const limit =
    Number.isInteger(configuredMax) && configuredMax > 0
      ? configuredMax
      : maxRequests;

  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 menit
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message,
        error: {
          code: "RATE_LIMIT_EXCEEDED",
        },
      });
    },
  });
}

export const registerRateLimiter = createAuthRateLimiter({
  maxRequests: 20,
  message: "Too many registration attempts. Please try again later.",
});

export const loginRateLimiter = createAuthRateLimiter({
  maxRequests: 25,
  message: "Too many login attempts. Please try again later.",
});

export const accountUpdateRateLimiter = createAuthRateLimiter({
  maxRequests: 30,
  message: "Too many account security updates. Please try again later.",
});
