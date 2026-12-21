import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import { USER_ROLES } from "../constants/roles.js";

import {
  getPendingDoctors,
  getDoctorDetails,
  approveDoctorApplication,
  rejectDoctorApplication,
  suspendDoctorAccount,
  reactivateDoctorAccount,
} from "../controllers/admin-doctor-verification.controller.js";

export const createAdminDoctorVerificationRoutes = (auth) => {
  const router = Router();

  router.use(authenticate(auth));
  router.use(authorize(USER_ROLES.ADMIN));

  router.get("/pending", getPendingDoctors);

  router.get("/:doctorId", getDoctorDetails);

  router.patch("/:doctorId/approve", approveDoctorApplication);

  router.patch("/:doctorId/reject", rejectDoctorApplication);

  router.patch("/:doctorId/suspend", suspendDoctorAccount);

  router.patch("/:doctorId/reactivate", reactivateDoctorAccount);

  return router;
};