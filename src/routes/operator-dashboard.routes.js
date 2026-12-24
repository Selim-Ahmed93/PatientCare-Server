import { Router } from "express";

import {
  getMyOperatorDashboard,
} from "../controllers/operator-dashboard.controller.js";
import {
  getOperatorAnalytics,
} from "../controllers/analytics.controller.js";

import {
  authenticate,
} from "../middlewares/auth.middleware.js";

import {
  authorize,
} from "../middlewares/role.middleware.js";

import {
  USER_ROLES,
} from "../constants/roles.js";

const createOperatorDashboardRoutes = (auth) => {
  const router = Router();

  router.use(
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR)
  );

  router.get(
    "/dashboard",
    getMyOperatorDashboard
  );

  router.get(
    "/analytics",
    getOperatorAnalytics
  );

  return router;
};

export default createOperatorDashboardRoutes;