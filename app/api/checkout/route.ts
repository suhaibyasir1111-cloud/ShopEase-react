import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import { handleCheckoutRequest } from "@/app/lib/checkout-handler";

export async function POST(request: Request) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid checkout data" },
        { status: 400 }
      );
    }

    const response = await handleCheckoutRequest(user.id, body);
    if (response.status >= 500) {
      console.error("Checkout failed");
    }
    return NextResponse.json(response.body, { status: response.status });
  } catch (error) {
    console.error("Checkout failed");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}