import { checkoutSchema } from "./schemas/checkout.ts";
import { checkout, CheckoutError } from "./checkout.ts";
import {
  buildCheckoutResponse,
  type CheckoutHttpResponse,
  type CheckoutResult,
} from "./checkout-response.ts";

/**
 * Framework-agnostic checkout request handler.
 *
 * Returns a plain `{ status, body }` so the route and tests share one code
 * path. A definitive payment failure yields 402 with the order/payment/attempt
 * preserved; PENDING/UNKNOWN/PAID/COD yield 201; validation yields 400; a
 * CheckoutError yields 409; unexpected errors yield 500.
 */
export async function handleCheckoutRequest(
  userId: number,
  body: unknown,
  deps: { db?: unknown } = {}
): Promise<CheckoutHttpResponse> {
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid checkout data" } };
  }

  const { items, shipping, paymentMethod, idempotencyKey } = parsed.data;

  try {
    const result = await checkout(
      userId,
      items,
      shipping,
      { paymentMethod, idempotencyKey },
      deps
    );
    return buildCheckoutResponse(result as CheckoutResult);
  } catch (error) {
    if (error instanceof CheckoutError) {
      return { status: 409, body: { error: error.message } };
    }
    return { status: 500, body: { error: "Internal server error" } };
  }
}