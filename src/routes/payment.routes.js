import { Router } from "express";

import {
  createCheckout,
  listMyPayments,
} from "../controllers/payment.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import { USER_ROLES } from "../constants/roles.js";

const createPaymentRoutes = (auth) => {
  const router = Router();

  router.post(
    "/checkout-session",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    createCheckout
  );

  router.get(
    "/me",
    authenticate(auth),
    authorize(USER_ROLES.USER),
    listMyPayments
  );

  return router;
};

export default createPaymentRoutes;