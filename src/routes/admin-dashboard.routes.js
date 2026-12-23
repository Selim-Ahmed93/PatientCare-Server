import { Router } from "express";

import { getAdminDashboard } from "../controllers/admin-dashboard.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createAdminDashboardRoutes = (auth) => {
  const router = Router();

  router.use(authenticate(auth));
  router.use(authorize(USER_ROLES.ADMIN));

  router.get("/stats", getAdminDashboard);

  return router;
};

export default createAdminDashboardRoutes;