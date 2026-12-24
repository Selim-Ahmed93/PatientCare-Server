import { rateLimit } from "express-rate-limit";

export const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  standardHeaders: true,

  legacyHeaders: false,

  // Authentication middleware runs before this limiter.
  // Each authenticated user gets an independent limit.
  keyGenerator: (req) => req.auth.user.id,

  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      message:
        "You have reached the AI assistant request limit. Please try again later.",
      code: "AI_RATE_LIMIT_EXCEEDED",
    });
  },

  message: {
    success: false,
    message: "Too many AI requests. Please try again later.",
    code: "AI_RATE_LIMIT_EXCEEDED",
  },
});