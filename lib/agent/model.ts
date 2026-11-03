import { google, type GoogleLanguageModelOptions } from "@ai-sdk/google";
import { APICallError, type LanguageModel, wrapLanguageModel } from "ai";

/** Gemini model shared by the agent and its sub-calls (e.g. drafting a project plan). */
export const MODEL_ID = process.env.GEMINI_MODEL || "gemini-3.8-flash";

/** Used when the main model is overloaded (503), rate-limited or retired, so the chat keeps working. */
const FALLBACK_MODEL_ID = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite";

// Overloaded / rate-limited (retryable), or the model was retired (404).
const isUnavailable = (error: unknown) =>
  APICallError.isInstance(error) && (error.isRetryable || error.statusCode === 404);

function withFallback(primaryId: string, fallbackId: string): LanguageModel {
  const primary = google(primaryId);
  if (!fallbackId || fallbackId === primaryId) return primary;
  const fallback = google(fallbackId);
  const warn = (error: unknown) =>
    console.warn(`[chat] ${primaryId} unavailable (${(error as Error).message.slice(0, 120)}); using ${fallbackId}.`);

  return wrapLanguageModel({
    model: primary,
    middleware: {
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await doGenerate();
        } catch (error) {
          if (!isUnavailable(error)) throw error;
          warn(error);
          return fallback.doGenerate(params);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (error) {
          if (!isUnavailable(error)) throw error;
          warn(error);
          return fallback.doStream(params);
        }
      },
    },
  });
}

export const agentModel = withFallback(MODEL_ID, FALLBACK_MODEL_ID);

// `thinkingLevel` only exists on Gemini 3+; older models keep their default thinking.
// "low" (not "minimal") because some Gemini 3 models, e.g. 3.8 Flash, reject "minimal".
// Both the default model and the fallback accept it.
export const googleOptions: GoogleLanguageModelOptions = /^gemini-[12]\./.test(MODEL_ID)
  ? {}
  : { thinkingConfig: { thinkingLevel: "low" } };
