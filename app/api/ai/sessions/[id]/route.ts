import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import {
  getOwnedSession,
  getSessionMessages,
  MemoryAccessError,
} from "@/app/lib/ai/memory";

export const runtime = "nodejs";

export async function GET(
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
      return NextResponse.json({ error: "Invalid session ID." }, { status: 400 });
    }

    const session = await getOwnedSession(user.id, sessionId);
    const messages = await getSessionMessages(sessionId, 100);

    return NextResponse.json({ session, messages }, { status: 200 });
  } catch (error) {
    if (error instanceof MemoryAccessError) {
      return NextResponse.json(
        { error: error.code === "FORBIDDEN" ? "Forbidden." : "Session not found." },
        error.code === "FORBIDDEN" ? { status: 403 } : { status: 404 }
      );
    }

    return NextResponse.json(
      { error: "Session could not be retrieved." },
      { status: 500 }
    );
  }
}
