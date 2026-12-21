export type CheckoutResult = {
  order: unknown;
  payment: unknown;
  paymentStatus: string | null;
  attempt: unknown;
  idempotentDuplicate: boolean;
};

export type CheckoutHttpResponse = {
  status: number;
  body: Record<string, unknown>;
};

const FAILED_MESSAGE =
  "Your payment could not be completed. The order and payment attempt are preserved so you can retry.";

/**
 * Map a checkout result to an HTTP response.
 *
 * A definitive payment failure (paymentStatus === "FAILED") returns 402 with
 * the created order/payment/attempt preserved for retry/recovery. PENDING,
 * UNKNOWN (which persists as PENDING), success (PAID), and COD (PENDING) all
 * return 201. UNKNOWN is never converted to FAILED here; the decision keys
 * only on the authoritative payment status.
 */
export function buildCheckoutResponse(
  result: CheckoutResult
): CheckoutHttpResponse {
  const payload = {
    order: result.order,
    payment: result.payment,
    paymentStatus: result.paymentStatus,
    attempt: result.attempt,
    idempotentDuplicate: result.idempotentDuplicate,
  };

  if (result.paymentStatus === "FAILED") {
    return {
      status: 402,
      body: {
        error: "Payment failed",
        message: FAILED_MESSAGE,
        retryable: true,
        ...payload,
      },
    };
  }

  return {
    status: 201,
    body: { message: "Checkout successful", ...payload },
  };
}

/**
 * Client-side decision: advance the checkout (clear cart, navigate to the
 * order page) only for a successful non-failed response. A definitive FAILED
 * payment never advances regardless of HTTP status, and non-2xx never
 * advances. PENDING/UNKNOWN (201 with paymentStatus PENDING) and PAID advance.
 */
export function shouldAdvanceCheckout(
  httpStatus: number,
  paymentStatus: string | null | undefined
): boolean {
  if (httpStatus !== 201) return false;
  if (paymentStatus === "FAILED") return false;
  return paymentStatus !== null && paymentStatus !== undefined;
}