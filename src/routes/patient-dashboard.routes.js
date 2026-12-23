import { Router } from "express";

import {
  getMyDashboard,
  getMyUpcomingAppointments,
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

  router.use(
    authenticate(auth),
    authorize(USER_ROLES.USER)
  );

  router.get(
    "/dashboard",
    getMyDashboard
  );

  router.get(
    "/appointments/upcoming",
    getMyUpcomingAppointments
  );

  return router;
};

export default createPatientDashboardRoutes;