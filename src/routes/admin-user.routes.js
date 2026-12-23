import { Router } from "express";

import {
  getUsers,
  getUserDetails,
  updateUserRole,
  updateUserStatus,
} from "../controllers/admin-user.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createAdminUserRoutes = (auth) => {
  const router = Router();

  router.use(authenticate(auth));
  router.use(authorize(USER_ROLES.ADMIN));

  router.get("/", getUsers);
  router.get("/:userId", getUserDetails);
  router.patch("/:userId/role", updateUserRole);
  router.patch("/:userId/status", updateUserStatus);

  return router;
};

export default createAdminUserRoutes;