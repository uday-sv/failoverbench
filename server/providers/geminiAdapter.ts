import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { ProviderConfig, RequestCapability } from "../../shared/types.ts";
import { estimateTokensFromText } from "../gateway/cost.ts";
import { classifyUpstreamError, ProviderError } from "../gateway/errors.ts";

export interface ProviderCallOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new ProviderError({
      code: "AUTH_ERROR",
      message: "GEMINI_API_KEY is not configured on the server. Check Settings > Secrets.",
      httpStatus: 503,
      retryable: false,
    });
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedApiKey = apiKey;
  }

  return cachedClient;
}

/**
 * Wraps an async promise with a strict per-attempt timeout so a stalled
 * upstream request never hangs the gateway indefinitely.
 */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new ProviderError({
              code: "TIMEOUT",
              message: `Request timed out after ${timeoutMs}ms.`,
              httpStatus: 504,
              retryable: true,
            }),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function callLiveGeminiProvider(params: {
  provider: ProviderConfig;
  prompt: string;
  requirement: RequestCapability;
  timeoutMs: number;
}): Promise<ProviderCallOutput> {
  const { provider, prompt, requirement, timeoutMs } = params;
  const ai = getGeminiClient();

  const isGemini4 = provider.modelId.startsWith("gemini-4-");
  const config: Record<string, unknown> = {};

  // Use LOW thinking level on Gemini 4 models to keep gateway latency predictable.
  // Gemini 3.5 Flash-Lite defaults to MINIMAL thinking and does not need override.
  if (isGemini4) {
    config.thinkingConfig = {
      thinkingLevel: ThinkingLevel.LOW,
    };
  }

  if (requirement === "json_output") {
    config.responseMimeType = "application/json";
    config.responseSchema = {
      type: Type.OBJECT,
      properties: {
        summary: {
          type: Type.STRING,
          description: "Concise direct answer to the prompt.",
        },
        keyPoints: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Up to 3 short factual points.",
        },
      },
      required: ["summary", "keyPoints"],
    };
  } else if (requirement === "long_context") {
    config.systemInstruction = "Respond concisely in 2-4 sentences based on the provided context.";
  } else {
    config.systemInstruction = "Respond clearly and concisely in 2-4 sentences.";
  }

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: provider.modelId,
        contents: prompt,
        config,
      }),
      timeoutMs,
    );

    const text = (response.text ?? "").trim();
    if (!text) {
      throw new ProviderError({
        code: "MALFORMED_RESPONSE",
        message: `${provider.displayName} returned an empty response body.`,
        httpStatus: 502,
        retryable: true,
      });
    }

    const usage = response.usageMetadata;
    const inputTokens =
      typeof usage?.promptTokenCount === "number" && usage.promptTokenCount > 0
        ? usage.promptTokenCount
        : estimateTokensFromText(prompt);
    const outputTokens =
      typeof usage?.candidatesTokenCount === "number" && usage.candidatesTokenCount > 0
        ? usage.candidatesTokenCount
        : estimateTokensFromText(text);

    return {
      text,
      inputTokens,
      outputTokens,
    };
  } catch (error) {
    throw classifyUpstreamError(error);
  }
}
