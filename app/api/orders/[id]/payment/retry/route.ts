import { NextResponse } from "next/server";
import { z } from "zod";
import auth from "@/app/lib/auth";
import { CheckoutError } from "@/app/lib/checkout";
import {
  nm,
  type PaymentAttemptRecord,
} from "@/app/lib/checkout";
import { createRetryAttempt } from "@/app/lib/payment/retry";
import { resolvePaymentAttempt } from "@/app/lib/payment/orchestration";
import prisma from "@/app/lib/prisma";

const RETRY_SCHEMA = z.object({
  idempotencyKey: z.string().trim().min(8).max(100),
});

// PENDING attempts are never expired based on age alone. An old provider
// request may still be executing when an attempt is marked PENDING. Instead
// of blind expiration, PENDING attempts are recovered (resumed) using the
// same idempotency key so a late provider response is reconciled safely.
const INELIGIBLE_STATUSES = ["PAID", "CANCELLED", "REFUNDED"];

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const result = RETRY_SCHEMA.safeParse(body);
  if (!result.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { id } = await params;
  const orderId = Number(id);

  if (!Number.isInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: "Invalid order ID" }, { status: 400 });
  }

  const idempotencyKey = result.data.idempotencyKey;

  // Order ownership check: the order must belong to the authenticated user.
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id },
    select: {
      id: true,
      userId: true,
      status: true,
    },
  });

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Fetch payment separately (stale generated client may not include it on Order).
  const payment = await nm(prisma).payment.findUnique({
    where: { orderId },
  });

  if (!payment) {
    return NextResponse.json(
      { error: "No payment record for this order" },
      { status: 400 }
    );
  }

  if (payment.method !== "MOCK_CARD") {
    return NextResponse.json(
      { error: "Retry is only available for MOCK_CARD orders" },
      { status: 400 }
    );
  }

  if (INELIGIBLE_STATUSES.includes(payment.status)) {
    return NextResponse.json(
      { error: "Payment is not eligible for retry" },
      { status: 409 }
    );
  }

  // Idempotency: if the key already exists for THIS payment, either replay
  // the resolved attempt or recover an interrupted PENDING one.
  const existingAttempt = await nm(prisma).paymentAttempt.findFirst({
    where: { idempotencyKey },
  });

  let recoveringPending = false;
  let attemptForProvider: PaymentAttemptRecord | null = null;

  if (existingAttempt) {
    if (existingAttempt.paymentId === payment.id) {
      if (existingAttempt.status === "PENDING") {
        // Same-key PENDING request: safely recover/resume the existing
        // operation instead of creating a duplicate or blindly expiring.
        recoveringPending = true;
        attemptForProvider = existingAttempt;
      } else {
        return NextResponse.json(
          {
            attemptId: existingAttempt.id,
            attemptNumber: existingAttempt.attemptNumber,
            status: existingAttempt.status,
            paymentStatus: payment.status,
            idempotentReplay: true,
            message:
              existingAttempt.status === "SUCCEEDED"
                ? "Payment already succeeded"
                : existingAttempt.status === "FAILED"
                  ? "Previous attempt failed"
                  : "Attempt already exists",
          },
          { status: 200 }
        );
      }
    } else {
      // Same key associated with a different payment — reject safely.
      return NextResponse.json(
        { error: "Checkout key already in use for a different payment" },
        { status: 409 }
      );
    }
  }

  let attempt: PaymentAttemptRecord | null = null;
  if (!recoveringPending) {
    try {
      // Shared, locked creation: serializes concurrent retries on the Payment
      // row, reactivates reservations with conditional guards, and creates the
      // PENDING attempt (one active attempt per payment).
      attempt = await createRetryAttempt(prisma, {
        orderId,
        paymentId: payment.id,
        idempotencyKey,
      });
    } catch (error) {
      if (error instanceof CheckoutError) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      console.error("Retry failed");
      return NextResponse.json(
        { error: "Internal server error" },
        { status: 500 }
      );
    }
    attemptForProvider = attempt;
  }

  // Provider call and atomic resolution are handled by the shared
  // orchestration service: it locks the attempt, invokes the provider
  // outside any DB transaction, and conditionally transitions attempt +
  // payment + stock reservations only from PENDING. The provider
  // idempotency key is preserved so a late response is reconciled safely.
  const resolveAttemptId = recoveringPending
    ? existingAttempt!.id
    : attemptForProvider!.id;
  await resolvePaymentAttempt(
    prisma,
    resolveAttemptId,
    payment.id,
    orderId,
    idempotencyKey,
    payment.amount
  );

  // Return the actual persisted state, not merely the provider outcome.
  const finalPayment = await nm(prisma).payment.findUnique({
    where: { id: payment.id },
  });
  const finalAttempt = await nm(prisma).paymentAttempt.findUnique({
    where: { id: resolveAttemptId },
  });

  return NextResponse.json(
    {
      success: finalPayment?.status === "PAID",
      attemptId: finalAttempt?.id ?? resolveAttemptId,
      attemptNumber: finalAttempt?.attemptNumber ?? (recoveringPending ? existingAttempt!.attemptNumber : attemptForProvider!.attemptNumber),
      status: finalAttempt?.status ?? null,
      paymentStatus: finalPayment?.status ?? null,
      message:
        finalPayment?.status === "PAID"
          ? "Payment successful"
          : finalPayment?.status === "FAILED"
            ? finalAttempt?.failureReason || "Payment failed"
            : "Payment processing",
    },
    { status: 200 }
  );
}
