import {
  nm,
  computeReservationActions,
  CheckoutError,
  type PaymentAttemptRecord,
} from "../checkout.ts";

export const RESERVATION_TTL_MS = 30 * 60 * 1000;
export const INELIGIBLE_PAYMENT_STATUSES = ["PAID", "CANCELLED", "REFUNDED"];

/**
 * Create a new PENDING payment attempt for a retry and reconcile stock
 * reservations, atomically and under a row lock on the Payment.
 *
 * Concurrency safety:
 * - The Payment row is FOR UPDATE-locked for the whole transaction, so
 *   concurrent retries for the same payment serialize here.
 * - Under that lock it re-reads the payment and refuses if the payment is
 *   terminal or any PENDING attempt already exists (one active attempt).
 * - Reservation reactivation is conditional/guarded:
 *     ACTIVE expired -> extend expiry ONLY (stock already deducted, no
 *                      second decrement), guarded on status ACTIVE.
 *     RELEASED       -> conditional stock decrement (stock >= qty) then
 *                      reactivate, guarded on status RELEASED.
 *     CONSUMED/unexpired ACTIVE -> skip.
 * - A conditional update that affects != 1 row aborts the transaction, so a
 *   concurrent state change cannot be silently overwritten or double-apply.
 *
 * The caller then invokes the shared orchestration service to run the provider
 * (outside any transaction) and resolve the new attempt.
 *
 * @throws CheckoutError on terminal payment, existing PENDING attempt,
 *   missing reservations, insufficient stock, or a reservation state change.
 */
export async function createRetryAttempt(
  db: unknown,
  args: { orderId: number; paymentId: number; idempotencyKey: string }
): Promise<PaymentAttemptRecord> {
  return nm(db).$transaction(async (tx) => {
    const tdb = nm(tx);

    // Serialize concurrent retries for the same payment on the Payment row.
    await tdb.$queryRaw`SELECT id FROM "Payment" WHERE id = ${args.paymentId} FOR UPDATE`;

    const currentPayment = await tdb.payment.findUnique({
      where: { id: args.paymentId },
    });
    if (!currentPayment) throw new CheckoutError("Payment not found");
    if (currentPayment.method !== "MOCK_CARD") {
      throw new CheckoutError("Invalid payment method");
    }
    if (INELIGIBLE_PAYMENT_STATUSES.includes(currentPayment.status)) {
      throw new CheckoutError("Payment is not eligible for retry");
    }

    // One active attempt per payment at a time.
    const pending = await tdb.paymentAttempt.findFirst({
      where: { paymentId: args.paymentId, status: "PENDING" },
    });
    if (pending) {
      throw new CheckoutError("A payment attempt is already in progress");
    }

    const reservations = await tdb.stockReservation.findMany({
      where: { orderId: args.orderId },
    });
    if (reservations.length === 0) {
      throw new CheckoutError("No stock reservations found for this order");
    }

    const last = await tdb.paymentAttempt.findFirst({
      where: { paymentId: args.paymentId },
      orderBy: { attemptNumber: "desc" },
    });
    const attemptNumber = (last?.attemptNumber ?? 0) + 1;

    const now = new Date();
    const actions = computeReservationActions(reservations, now);
    for (const action of actions) {
      const reservation = action.reservation;
      if (action.kind === "skip") continue;

      if (action.kind === "extend") {
        // ACTIVE expired: stock already deducted; extend only, never re-deduct.
        const extended = await tdb.stockReservation.updateMany({
          where: { id: reservation.id, status: "ACTIVE" },
          data: {
            status: "ACTIVE",
            expiresAt: new Date(Date.now() + RESERVATION_TTL_MS),
          },
        });
        if (extended.count !== 1) {
          throw new CheckoutError("Reservation state changed during retry");
        }
        continue;
      }

      // deduct-and-reactivate (RELEASED): stock restored -> deduct again then
      // reactivate. Decrement is stock-guarded; reactivation is status-guarded.
      const stockUpdate = await tdb.product.updateMany({
        where: {
          id: reservation.productId,
          stock: { gte: reservation.quantity },
        },
        data: { stock: { decrement: reservation.quantity } },
      });
      if (stockUpdate.count === 0) {
        throw new CheckoutError("Stock unavailable for retry");
      }
      const reactivated = await tdb.stockReservation.updateMany({
        where: { id: reservation.id, status: "RELEASED" },
        data: {
          status: "ACTIVE",
          expiresAt: new Date(Date.now() + RESERVATION_TTL_MS),
        },
      });
      if (reactivated.count !== 1) {
        throw new CheckoutError("Reservation state changed during retry");
      }
    }

    try {
      return await tdb.paymentAttempt.create({
        data: {
          paymentId: args.paymentId,
          attemptNumber,
          status: "PENDING",
          idempotencyKey: args.idempotencyKey,
          provider: "MOCK_CARD",
        },
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "P2002") {
        // Global idempotencyKey collision (another attempt won the key).
        throw new CheckoutError("A payment attempt with this idempotency key already exists");
      }
      throw error;
    }
  });
}