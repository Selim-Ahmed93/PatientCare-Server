import {
  generateAIResponse,
  AI_DISCLAIMER,
} from "../services/ai.service.js";

export const chatWithAI = async (req, res, next) => {
  try {
    const { message } = req.body || {};

    if (
      typeof message !== "string" ||
      !message.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid message is required.",
        code: "INVALID_AI_MESSAGE",
      });
    }

    const normalizedMessage = message.trim();

    if (normalizedMessage.length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Message cannot exceed 2000 characters.",
        code: "AI_MESSAGE_TOO_LONG",
      });
    }

    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(normalizedMessage)) {
      return res.status(400).json({
        success: false,
        message: "Message contains unsupported characters.",
        code: "INVALID_AI_MESSAGE",
      });
    }

    const result = await generateAIResponse(
      normalizedMessage
    );

    return res.status(200).json({
      success: true,
      message: "AI response generated successfully.",
      data: {
        conversationId: null,
        reply: result.reply,
        suggestedDepartment: result.suggestedDepartment,
        recommendedDoctors: result.recommendedDoctors,
        recommendedSlots: result.recommendedSlots,
        disclaimer: AI_DISCLAIMER,
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code || "AI_REQUEST_FAILED",
      });
    }

    return next(error);
  }
};