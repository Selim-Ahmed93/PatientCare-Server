import { Router } from "express";

import {
  getMyDashboard,
} from "../controllers/patient-dashboard.controller.js";

import {
  authenticate,
} from "../middlewares/auth.middleware.js";

import {
  authorize,
} from "../middlewares/role.middleware.js";

import {
  USER_ROLES,
} from "../constants/roles.js";

const createPatientDashboardRoutes = (auth) => {
  const router = Router();

  router.get(
    "/dashboard",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    getMyDashboard
  );

  return router;
};

export default createPatientDashboardRoutes;