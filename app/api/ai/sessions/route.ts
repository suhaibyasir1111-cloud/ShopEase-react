import { NextResponse } from "next/server";
import { z } from "zod";
import auth from "@/app/lib/auth";
import {
  createSession,
  listSessions,
  MemoryAccessError,
} from "@/app/lib/ai/memory";

export const runtime = "nodejs";

const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
});

export async function GET() {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const sessions = await listSessions(user.id);
    return NextResponse.json({ sessions }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Sessions could not be retrieved." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }

    const parsed = createSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a title of up to 100 characters." },
        { status: 400 }
      );
    }

    const session = await createSession(user.id, parsed.data.title);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof MemoryAccessError) {
      return NextResponse.json({ error: "Session access denied." }, { status: 404 });
    }
    return NextResponse.json(
      { error: "Session could not be created." },
      { status: 500 }
    );
  }
}
