
import "server-only";

import { GoogleGenAI } from "@google/genai";

export type AIProviderFailureStage =
  | "provider"
  | "timeout"
  | "empty_output"
  | "json_parse";

export class AIProviderFailure extends Error {
  constructor(
    readonly stage: AIProviderFailureStage,
    readonly httpStatus?: number,
    readonly providerCode?: string | number
  ) {
    super(`AI provider failure: ${stage}`);
    this.name = "AIProviderFailure";
  }
}

function getErrorRecord(error: unknown): Record<string, unknown> | undefined {
  return typeof error === "object" && error !== null
    ? (error as Record<string, unknown>)
    : undefined;
}

function getSafeCode(value: unknown): string | number | undefined {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }

  if (
    typeof value === "string" &&
    /^[A-Za-z0-9_.-]{1,64}$/.test(value)
  ) {
    return value;
  }
}

function getProviderErrorDetails(error: unknown): {
  httpStatus?: number;
  providerCode?: string | number;
} {
  const record = getErrorRecord(error);
  const providerError = getErrorRecord(record?.error);
  const status =
    typeof record?.status === "number"
      ? record.status
      : typeof record?.statusCode === "number"
        ? record.statusCode
        : undefined;

  return {
    httpStatus:
      status !== undefined && status >= 100 && status <= 599
        ? status
        : undefined,
    providerCode:
      getSafeCode(providerError?.status) ??
      getSafeCode(providerError?.code) ??
      getSafeCode(record?.code),
  };
}

function isTimeoutError(error: unknown, httpStatus?: number): boolean {
  const record = getErrorRecord(error);
  const name = typeof record?.name === "string" ? record.name : "";
  const code = getSafeCode(record?.code);

  return (
    httpStatus === 408 ||
    name === "TimeoutError" ||
    name === "AbortError" ||
    code === "ETIMEDOUT" ||
    code === "ECONNABORTED" ||
    code === "UND_ERR_CONNECT_TIMEOUT"
  );
}

export async function generateGeminiJson(
  prompt: string
): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new AIProviderFailure("provider", undefined, "MISSING_API_KEY");
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 20_000,
      retryOptions: { attempts: 1 },
    },
  });

  let response;
  try {
    response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string" },
            category: {
              type: "string",
              enum: ["Watches", "Clothing", "Accessories"],
            },
          },
          required: ["title", "description", "category"],
        },
      },
    });
  } catch (error) {
    const details = getProviderErrorDetails(error);
    throw new AIProviderFailure(
      isTimeoutError(error, details.httpStatus) ? "timeout" : "provider",
      details.httpStatus,
      details.providerCode
    );
  }

  if (!response.text) {
    throw new AIProviderFailure("empty_output");
  }

  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    throw new AIProviderFailure("json_parse");
  }
}

export async function generateGeminiText(
  prompt: string,
  maxOutputTokens = 800
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new AIProviderFailure("provider", undefined, "MISSING_API_KEY");
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 20_000,
      retryOptions: { attempts: 1 },
    },
  });

  let response;
  try {
    response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: {
        maxOutputTokens,
      },
    });
  } catch (error) {
    const details = getProviderErrorDetails(error);
    throw new AIProviderFailure(
      isTimeoutError(error, details.httpStatus) ? "timeout" : "provider",
      details.httpStatus,
      details.providerCode
    );
  }

  const text = response.text?.trim();
  if (!text) {
    throw new AIProviderFailure("empty_output");
  }

  return text;
}
