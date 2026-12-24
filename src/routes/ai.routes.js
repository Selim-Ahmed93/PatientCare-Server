import { Router } from "express";

import {
  chatWithAI,
} from "../controllers/ai.controller.js";

import {
  authenticate,
} from "../middlewares/auth.middleware.js";

import {
  authorize,
} from "../middlewares/role.middleware.js";

import {
  aiRateLimiter,
} from "../middlewares/ai-rate-limit.middleware.js";

import {
  USER_ROLES,
} from "../constants/roles.js";

const createAIRoutes = (auth) => {
  const router = Router();

  router.use(
    authenticate(auth),
    authorize(USER_ROLES.USER),
    aiRateLimiter
  );

  router.post("/chat", chatWithAI);

  return router;
};

export default createAIRoutes;