import { Router } from "express";

import {
  getPayments,
  getPaymentDetails,
  refundPayment,
} from "../controllers/admin-payment.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createAdminPaymentRoutes = (auth) => {
  const router = Router();

  router.use(authenticate(auth));
  router.use(authorize(USER_ROLES.ADMIN));

  router.get("/", getPayments);
  router.get("/:paymentId", getPaymentDetails);
  router.post("/:paymentId/refund", refundPayment);

  return router;
};

export default createAdminPaymentRoutes;