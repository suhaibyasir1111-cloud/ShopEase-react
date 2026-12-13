import { NextResponse } from "next/server";
import { checkoutSchema } from "@/app/lib/schemas/checkout";
import { checkout, CheckoutError } from "@/app/lib/checkout";
import auth from "@/app/lib/auth";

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

    const result = checkoutSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: "Invalid checkout data" },
        { status: 400 }
      );
    }

    const { items, shipping } = result.data;
    const order = await checkout(user.id, items, shipping);

    return NextResponse.json(
      { message: "Checkout successful", order },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof CheckoutError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    console.error("Checkout failed");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
