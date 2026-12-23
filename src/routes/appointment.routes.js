import { Router } from "express";

import {
  bookAppointment,
  cancelMyAppointment,
  getAppointmentDetails,
  listMyAppointments,
  listDoctorAppointments,
  startDoctorAppointment,
  completeDoctorAppointment,
} from "../controllers/appointment.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createAppointmentRoutes = (auth) => {
  const router = Router();

  // Patient-only routes
  router.post(
    "/",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    bookAppointment
  );

  router.get(
    "/me",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    listMyAppointments
  );

  router.patch(
    "/:appointmentId/cancel",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    cancelMyAppointment
  );

  // Doctor-only routes
  router.get(
    "/doctor/me",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    listDoctorAppointments
  );

  router.patch(
    "/:appointmentId/start",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    startDoctorAppointment
  );

  router.patch(
    "/:appointmentId/complete",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    completeDoctorAppointment
  );

  // Patient, assigned doctor or admin
  router.get(
    "/:appointmentId",
    authenticate(auth),
    authorize(
      USER_ROLES.USER,
      USER_ROLES.OPERATOR,
      USER_ROLES.ADMIN
    ),
    getAppointmentDetails
  );

  return router;
};

export default createAppointmentRoutes;