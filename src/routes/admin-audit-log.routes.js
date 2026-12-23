import { Router } from "express";

import { getAuditLogs } from "../controllers/admin-audit-log.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createAdminAuditLogRoutes = (auth) => {
  const router = Router();

  router.use(authenticate(auth));
  router.use(authorize(USER_ROLES.ADMIN));

  router.get("/", getAuditLogs);

  return router;
};

export default createAdminAuditLogRoutes;