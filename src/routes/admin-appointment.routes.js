import { Router } from "express";

import {
  listAdminAppointments,
} from "../controllers/appointment.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

export const createAdminAppointmentRoutes = (auth) => {
  const router = Router();

  router.use(
    authenticate(auth),
    authorize(USER_ROLES.ADMIN)
  );

  router.get("/", listAdminAppointments);

  return router;
};