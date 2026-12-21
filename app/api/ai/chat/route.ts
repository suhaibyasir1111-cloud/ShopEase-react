import { randomUUID } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import { AIProviderFailure, } from "@/app/lib/ai/providers/gemini";
import {
  AIProductValidationFailure,
  generateProductDetails,
} from "@/app/lib/ai/service";

export const runtime = "nodejs";

const productIdeaRequestSchema = z.object({
  idea: z.string().trim().min(1).max(500),
});

function jsonResponse(
  body: unknown,
  status: number,
  requestId: string
): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set("x-request-id", requestId);
  return response;
}

export async function POST(request: Request) {
  const requestId = randomUUID();
  let user;
  try {
    user = await auth();
  } catch {
    console.error("AI product generation failed", {
      requestId,
      stage: "authentication",
      httpStatus: 500,
    });
    return jsonResponse(
      { error: "Unable to verify authorization." },
      500,
      requestId
    );
  }

  if (!user) {
    console.warn("AI product generation rejected", {
      requestId,
      stage: "authentication",
      httpStatus: 401,
    });
    return jsonResponse({ error: "Unauthorized." }, 401, requestId);
  }

  if (user.role !== "ADMIN") {
    console.warn("AI product generation rejected", {
      requestId,
      stage: "authentication",
      httpStatus: 403,
    });
    return jsonResponse({ error: "Forbidden." }, 403, requestId);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(
      { error: "Invalid JSON request body." },
      400,
      requestId
    );
  }

  const parsed = productIdeaRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonResponse(
      { error: "Enter a product idea of up to 500 characters." },
      400,
      requestId
    );
  }
  try {
    const product = await generateProductDetails(parsed.data.idea);
    return jsonResponse({ product }, 200, requestId);
  } catch (error) {
    if (error instanceof AIProviderFailure) {
      console.error("AI product generation failed", {
        requestId,
        stage: error.stage,
        ...(error.httpStatus !== undefined && {
          upstreamHttpStatus: error.httpStatus,
        }),
        ...(error.providerCode !== undefined && {
          providerCode: error.providerCode,
        }),
      });
    } else if (error instanceof AIProductValidationFailure) {
      console.error("AI product generation failed", {
        requestId,
        stage: "zod_validation",
        issues: error.issues,
      });
    } else {
      console.error("AI product generation failed", {
        requestId,
        stage: "provider",
        diagnosticCode: "UNCLASSIFIED_ERROR",
      });
    }

    return jsonResponse(
      { error: "Product details could not be generated. Please try again." },
      502,
      requestId
    );
  }
}
