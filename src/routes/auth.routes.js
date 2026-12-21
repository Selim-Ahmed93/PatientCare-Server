import { Router } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { isAPIError } from "better-auth/api";

import { authenticate } from "../middlewares/auth.middleware.js";

const createAuthRoutes = (auth) => {
  const router = Router();

  // Reusable profile response
  const getProfileData = (user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image ?? null,
    role: user.role,
    status: user.status,
    phone: user.phone ?? "",
    bio: user.bio ?? "",
  });

  // Get authenticated user's profile
  router.get("/me", authenticate(auth), (req, res) => {
    return res.status(200).json({
      success: true,
      message: "Authenticated user retrieved successfully.",
      data: getProfileData(req.auth.user),
    });
  });

  // Update authenticated user's profile
  router.patch("/me", authenticate(auth), async (req, res, next) => {
    try {
      const body = req.body;

      // Validate request body
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({
          success: false,
          message: "Invalid profile data.",
        });
      }

      // Only these fields are allowed
      const allowedFields = ["name", "phone", "bio"];

      const requestedFields = Object.keys(body);

      const invalidFields = requestedFields.filter(
        (field) => !allowedFields.includes(field)
      );

      if (invalidFields.length > 0) {
        return res.status(400).json({
          success: false,
          message: `These fields cannot be updated: ${invalidFields.join(", ")}`,
        });
      }

      if (requestedFields.length === 0) {
        return res.status(400).json({
          success: false,
          message: "At least one profile field is required.",
        });
      }

      const updates = {};

      // Validate name
      if (Object.hasOwn(body, "name")) {
        if (typeof body.name !== "string") {
          return res.status(400).json({
            success: false,
            message: "Name must be a string.",
          });
        }

        const name = body.name.trim();

        if (name.length < 2 || name.length > 80) {
          return res.status(400).json({
            success: false,
            message: "Name must be between 2 and 80 characters.",
          });
        }

        updates.name = name;
      }

      // Validate phone
      if (Object.hasOwn(body, "phone")) {
        if (typeof body.phone !== "string") {
          return res.status(400).json({
            success: false,
            message: "Phone must be a string.",
          });
        }

        const phone = body.phone.trim();

        const digitCount = phone.replace(/\D/g, "").length;

        if (
          phone &&
          (!/^\+?[\d\s()-]+$/.test(phone) ||
            digitCount < 7 ||
            digitCount > 15)
        ) {
          return res.status(400).json({
            success: false,
            message: "Please provide a valid phone number.",
          });
        }

        updates.phone = phone;
      }

      // Validate bio
      if (Object.hasOwn(body, "bio")) {
        if (typeof body.bio !== "string") {
          return res.status(400).json({
            success: false,
            message: "Bio must be a string.",
          });
        }

        const bio = body.bio.trim();

        if (bio.length > 500) {
          return res.status(400).json({
            success: false,
            message: "Bio cannot exceed 500 characters.",
          });
        }

        updates.bio = bio;
      }

      // Get authenticated request headers
      const headers = fromNodeHeaders(req.headers);

      // Update user through BetterAuth
      await auth.api.updateUser({
        body: updates,
        headers,
      });

      // Retrieve updated session
      const session = await auth.api.getSession({
        headers,
      });

      if (!session?.user) {
        return res.status(401).json({
          success: false,
          message: "Authentication required. Please log in.",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Profile updated successfully.",
        data: getProfileData(session.user),
      });
    } catch (error) {
      // Handle BetterAuth API errors
      if (isAPIError(error)) {
        return res.status(error.status).json({
          success: false,
          message: error.message || "Unable to update profile.",
        });
      }

      // Forward unexpected errors to global error handler
      return next(error);
    }
  });

  return router;
};

export default createAuthRoutes;