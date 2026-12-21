import { NextResponse } from "next/server";
import { z } from "zod";
import auth from "@/app/lib/auth";
import { sendMemoryMessage } from "@/app/lib/ai/memory";

export const runtime = "nodejs";

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  requestKey: z.string().trim().min(1).max(200).optional(),
});

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const { id } = await params;
    const sessionId = Number(id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return NextResponse.json(
        { error: "Invalid session ID." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await _request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a message of up to 4000 characters." },
        { status: 400 }
      );
    }

    const result = await sendMemoryMessage({
      userId: user.id,
      sessionId,
      content: parsed.data.content,
      requestKey: parsed.data.requestKey,
    });

    if (result.duplicate) {
      return NextResponse.json(
        {
          duplicate: true,
          message: result.message ?? null,
          session: result.session,
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        duplicate: false,
        message: result.message ?? null,
        userMessage: result.userMessage,
        session: result.session,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { error: "Message could not be sent." },
      { status: 500 }
    );
  }
}
