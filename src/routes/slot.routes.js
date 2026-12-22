import { Router } from "express";

import {
  listAvailableSlots,
  listDoctorAvailableSlots,
  listMySlots,
  addSlot,
  editSlot,
  removeSlot,
} from "../controllers/slot.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createSlotRoutes = (auth) => {
  const router = Router();

  // Public routes
  router.get("/available", listAvailableSlots);

  router.get(
    "/doctor/:doctorId",
    listDoctorAvailableSlots
  );

  // Operator-only routes
  router.get(
    "/me",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    listMySlots
  );

  router.post(
    "/",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    addSlot
  );

  router.patch(
    "/:slotId",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    editSlot
  );

  router.delete(
    "/:slotId",
    authenticate(auth),
    authorize(USER_ROLES.OPERATOR),
    removeSlot
  );

  return router;
};

export default createSlotRoutes;