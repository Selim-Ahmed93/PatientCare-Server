import { Router } from "express";

import {
  getMyDoctorProfile,
  createMyDoctorProfile,
  updateMyDoctorProfile,
} from "../controllers/doctor.controller.js";

import {
  getPublicDoctorCatalog,
} from "../controllers/doctor-catalog.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import { USER_ROLES } from "../constants/roles.js";

import {
  submitVerificationDocument,
  getMyVerificationStatus,
} from "../controllers/doctor-verification.controller.js";

import {
  parseVerificationDocumentUpload,
} from "../middlewares/verification-upload.middleware.js";

const createDoctorRoutes = (auth) => {
  const router = Router();

  const doctorAccess = authorize(
    USER_ROLES.USER,
    USER_ROLES.OPERATOR
  );

  // Public doctor catalog — no authentication required.
  router.get("/", getPublicDoctorCatalog);

  // Protected doctor routes.
  router.use(authenticate(auth), doctorAccess);

  router.get("/me", getMyDoctorProfile);

  router.post("/me", createMyDoctorProfile);

  router.patch("/me", updateMyDoctorProfile);

  router.post(
    "/me/verification-documents",
    parseVerificationDocumentUpload,
    submitVerificationDocument
  );

  router.get(
    "/me/verification-status",
    getMyVerificationStatus
  );

  return router;
};

export default createDoctorRoutes;