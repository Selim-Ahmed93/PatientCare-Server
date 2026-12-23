import {
  getAdminAuditLogs,
} from "../services/admin-audit-log.service.js";

export const getAuditLogs = async (req, res, next) => {
  try {
    const result = await getAdminAuditLogs(req.query);

    return res.status(200).json({
      success: true,
      message: "Audit logs retrieved successfully.",
      data: result,
    });
  } catch (error) {
    return next(error);
  }
};