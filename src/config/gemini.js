import { GoogleGenAI } from "@google/genai";

import { env } from "./env.js";

let geminiClient = null;

export const isGeminiConfigured = () => {
  return Boolean(env.GEMINI_API_KEY);
};

export const getGeminiClient = () => {
  if (!isGeminiConfigured()) {
    const error = new Error(
      "AI assistant is not configured."
    );

    error.statusCode = 503;
    error.code = "GEMINI_NOT_CONFIGURED";

    throw error;
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey: env.GEMINI_API_KEY,
    });
  }

  return geminiClient;
};

export const getGeminiModel = () => {
  return env.GEMINI_MODEL;
};