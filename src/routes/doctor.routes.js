import { Router } from "express";

import {
  getMyDoctorProfile,
  createMyDoctorProfile,
  updateMyDoctorProfile,
} from "../controllers/doctor.controller.js";

import {
  getPublicDoctorCatalog,
} from "../controllers/doctor-catalog.controller.js";

import {
  getPublicDoctorDetails,
} from "../controllers/public-doctor.controller.js";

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

  // Public doctor catalog.
  router.get("/", getPublicDoctorCatalog);

  // Protected doctor profile routes.
  router.get(
    "/me",
    authenticate(auth),
    doctorAccess,
    getMyDoctorProfile
  );

  router.post(
    "/me",
    authenticate(auth),
    doctorAccess,
    createMyDoctorProfile
  );

  router.patch(
    "/me",
    authenticate(auth),
    doctorAccess,
    updateMyDoctorProfile
  );

  // Protected verification routes.
  router.post(
    "/me/verification-documents",
    authenticate(auth),
    doctorAccess,
    parseVerificationDocumentUpload,
    submitVerificationDocument
  );

  router.get(
    "/me/verification-status",
    authenticate(auth),
    doctorAccess,
    getMyVerificationStatus
  );

  // Public doctor details.
  router.get("/:doctorId", getPublicDoctorDetails);

  return router;
};

export default createDoctorRoutes;