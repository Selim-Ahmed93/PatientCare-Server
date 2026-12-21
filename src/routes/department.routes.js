import { Router } from "express";

import {
  listDepartments,
  getDepartment,
  addDepartment,
  editDepartment,
  removeDepartment,
} from "../controllers/department.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createDepartmentRoutes = (auth) => {
  const router = Router();

  // Public routes
  router.get("/", listDepartments);
  router.get("/:departmentId", getDepartment);

  // Admin-only routes
  router.post(
    "/",
    authenticate(auth),
    authorize(USER_ROLES.ADMIN),
    addDepartment
  );

  router.patch(
    "/:departmentId",
    authenticate(auth),
    authorize(USER_ROLES.ADMIN),
    editDepartment
  );

  router.delete(
    "/:departmentId",
    authenticate(auth),
    authorize(USER_ROLES.ADMIN),
    removeDepartment
  );

  return router;
};

export default createDepartmentRoutes;