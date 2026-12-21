import { nm, type PaymentAttemptRecord } from "../checkout.ts";
import { mockPaymentProvider } from "../mockProvider.ts";

/**
 * Normalized provider outcome. Distinguishes a definitive decline from an
 * ambiguous timeout/unknown so the latter is never recorded as a failure.
 */
export type PaymentOutcome =
  | { kind: "success" }
  | { kind: "failure"; failureReason: string }
  | { kind: "unknown"; reason: string };

export type ResolvedAttempt = {
  attempt: PaymentAttemptRecord | null;
  paymentStatus: string | null;
  outcome: "success" | "failure" | "unknown" | "skipped";
  failureReason?: string;
  /** True when the provider outcome is ambiguous and a later reconciliation
   * (same idempotency key / provider status query) is required. */
  requiresReconciliation: boolean;
};

type ChargeResult =
  | { outcome: "success"; providerTransactionId: string }
  | { outcome: "failure"; providerTransactionId: string; failureReason: string }
  | { outcome: "unknown"; providerTransactionId: string; reason: string };

function normalizeCharge(result: ChargeResult): PaymentOutcome {
  switch (result.outcome) {
    case "success":
      return { kind: "success" };
    case "failure":
      return { kind: "failure", failureReason: result.failureReason };
    case "unknown":
      return { kind: "unknown", reason: result.reason };
  }
}

/**
 * Release ACTIVE reservations whose expiry has passed, restoring stock.
 * Each release is guarded by the current status (ACTIVE -> RELEASED) and only
 * restores stock when the transition actually happened. Callers must hold the
 * parent Payment row lock so this cannot race with reactivation/success.
 */
async function releaseExpiredReservations(
  tdb: ReturnType<typeof nm>,
  orderId: number
): Promise<void> {
  const expired = await tdb.stockReservation.findMany({
    where: { orderId, status: "ACTIVE", expiresAt: { lte: new Date() } },
  });
  for (const reservation of expired) {
    const released = await tdb.stockReservation.updateMany({
      where: { id: reservation.id, status: "ACTIVE" },
      data: { status: "RELEASED" },
    });
    if (released.count === 1) {
      await tdb.product.update({
        where: { id: reservation.productId },
        data: { stock: { increment: reservation.quantity } },
      });
    }
  }
}

/**
 * Resolve a PENDING payment attempt with the shared orchestration service.
 *
 * Concurrency safety (serverless-safe, no in-memory locks):
 * 1. Best-effort unlocked pre-check: skip if the attempt/payment is already
 *    terminal (avoids a pointless provider call).
 * 2. Provider call OUTSIDE any DB transaction (no lock held during network I/O).
 * 3. Single transaction that locks the Payment row then the Attempt row
 *    (consistent order to avoid deadlock), re-reads both under the lock, and
 *    only then applies a conditional state transition.
 *
 * State machine (authoritative, under lock):
 *  - success -> attempt PENDING->SUCCEEDED, payment PENDING->PAID,
 *    ACTIVE reservations ACTIVE->CONSUMED.
 *  - failure -> attempt PENDING->FAILED, payment PENDING->FAILED, release
 *    expired ACTIVE reservations (restore stock). Never transitions PAID.
 *  - unknown -> NO state change to payment/reservations; attempt stays PENDING
 *    with an UNKNOWN marker for reconciliation. A timeout is never a failure.
 *
 * Guards ensure a stale/late result cannot overwrite newer state: the attempt
 * and payment must still be PENDING under the lock, and an already-PAID
 * payment is never moved. Because the schema has no lease/generation column,
 * correctness relies on row locks + conditional transitions + a provider that
 * honors the idempotency key; a true single-executor lease would need a
 * schema change (documented, not applied).
 *
 * @param db - Prisma client or mock db
 * @param attemptId - PaymentAttempt id to resolve
 * @param paymentId - Parent Payment id
 * @param orderId - Parent Order id (for stock reservation updates)
 * @param idempotencyKey - Provider idempotency key (preserved across recovery)
 * @param total - Order total amount
 */
export async function resolvePaymentAttempt(
  db: unknown,
  attemptId: number,
  paymentId: number,
  orderId: number,
  idempotencyKey: string,
  total: number
): Promise<ResolvedAttempt> {
  // --- Best-effort pre-check (unlocked): avoid a pointless provider call ---
  // Skip only when the ATTEMPT is confirmed terminal AND the payment is
  // non-pending. If the attempt reads PENDING (possibly stale from a racing
  // winner that already committed the payment), proceed to the authoritative
  // locked transaction, which re-reads under lock and returns the true state.
  const pre = await nm(db).paymentAttempt.findUnique({ where: { id: attemptId } });
  const prePayment = await nm(db).payment.findUnique({ where: { id: paymentId } });
  if (pre?.status !== "PENDING" && prePayment?.status !== "PENDING") {
    const attemptConfirm = await nm(db).paymentAttempt.findUnique({ where: { id: attemptId } });
    if (attemptConfirm?.status !== "PENDING") {
      return {
        attempt: attemptConfirm,
        paymentStatus: prePayment?.status ?? null,
        outcome: "skipped",
        requiresReconciliation: false,
      };
    }
  }

  // --- Provider call: outside any transaction, no DB lock held ---
  let outcome: PaymentOutcome;
  try {
    const result = (await mockPaymentProvider.charge({
      amount: total,
      idempotencyKey,
    })) as ChargeResult;
    outcome = normalizeCharge(result);
  } catch (error) {
    // A thrown error during a provider call is ambiguous (timeout/connection
    // interruption), never a definitive decline.
    outcome = {
      kind: "unknown",
      reason: error instanceof Error ? error.message : "Provider call error",
    };
  }

  // --- Single authoritative transaction: lock Payment then Attempt ---
  let appliedOutcome: "success" | "failure" | "unknown" | "skipped" = "skipped";
  let appliedFailureReason: string | undefined;
  let needsReconciliation = false;
  await nm(db).$transaction(async (tx) => {
    const tdb = nm(tx);

    // Consistent lock order: Payment, then PaymentAttempt. This serializes
    // resolution against concurrent retry creation (which also locks Payment)
    // and against other resolvers, without holding any lock during the
    // provider call above.
    await tdb.$queryRaw`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
    await tdb.$queryRaw`SELECT id FROM "PaymentAttempt" WHERE id = ${attemptId} FOR UPDATE`;

    const attempt = await tdb.paymentAttempt.findUnique({
      where: { id: attemptId },
    });
    const payment = await tdb.payment.findUnique({
      where: { id: paymentId },
    });

    // Stale/late result guards: only transition a still-PENDING attempt on a
    // still-PENDING payment. An already-PAID (or other terminal) payment is
    // never modified, so a late failure cannot downgrade PAID -> FAILED.
    if (!attempt || !payment) return;
    if (attempt.status !== "PENDING" || payment.status !== "PENDING") return;

    if (outcome.kind === "success") {
      await tdb.paymentAttempt.update({
        where: { id: attemptId },
        data: { status: "SUCCEEDED", completedAt: new Date() },
      });
      await tdb.payment.update({
        where: { id: paymentId },
        data: { status: "PAID" },
      });
      // Consume active reservations (stock stays deducted; order fulfilled).
      await tdb.stockReservation.updateMany({
        where: { orderId, status: "ACTIVE" },
        data: { status: "CONSUMED" },
      });
      appliedOutcome = "success";
    } else if (outcome.kind === "failure") {
      await tdb.paymentAttempt.update({
        where: { id: attemptId },
        data: {
          status: "FAILED",
          failureReason: outcome.failureReason,
          completedAt: new Date(),
        },
      });
      await tdb.payment.update({
        where: { id: paymentId },
        data: { status: "FAILED" },
      });
      // Release expired reservations and restore their stock (guarded).
      await releaseExpiredReservations(tdb, orderId);
      appliedOutcome = "failure";
      appliedFailureReason = outcome.failureReason;
    } else {
      // unknown: leave payment/reservations untouched; keep attempt PENDING
      // with an UNKNOWN marker so reconciliation can resume with the same
      // idempotency key. Never record a timeout as a failure.
      await tdb.paymentAttempt.update({
        where: { id: attemptId },
        data: { failureReason: `UNKNOWN: ${outcome.reason}` },
      });
      appliedOutcome = "unknown";
      needsReconciliation = true;
    }
  });

  // --- Return actual persisted state (re-read; avoid a stale pre-check fallback) ---
  let attempt = await nm(db).paymentAttempt.findUnique({
    where: { id: attemptId },
  });
  if (!attempt) attempt = await nm(db).paymentAttempt.findUnique({ where: { id: attemptId } });
  const payment = await nm(db).payment.findUnique({
    where: { id: paymentId },
  });

  return {
    attempt: attempt ?? pre,
    paymentStatus: payment?.status ?? prePayment?.status ?? null,
    outcome: appliedOutcome,
    failureReason: appliedFailureReason,
    requiresReconciliation: needsReconciliation,
  };
}