import  prisma  from "./prisma.ts";
import { checkoutSchema } from "./schemas/checkout.ts";
import { resolvePaymentAttempt, type ResolvedAttempt } from "./payment/orchestration.ts";

type ShippingInfo = {
  name: string;
  phone: string;
  address: string;
  city: string;
  postalCode: string;
};

type CheckoutOptions = {
  paymentMethod?: "COD" | "MOCK_CARD";
  idempotencyKey?: string;
};

const RESERVATION_TTL_MS = 30 * 60 * 1000;

// Typed accessors for models not yet present in the stale generated Prisma
// client. Cast via `unknown` (never `any`) so the no-any rule is respected
// while `prisma generate` remains forbidden.
export interface PaymentRecord {
  id: number;
  orderId: number;
  method: string;
  status: string;
  amount: number;
  checkoutKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentCreateData {
  orderId: number;
  method: "COD" | "MOCK_CARD";
  status: string;
  amount: number;
  checkoutKey?: string;
}

export interface PaymentAttemptRecord {
  id: number;
  paymentId: number;
  attemptNumber: number;
  status: string;
  idempotencyKey: string;
  provider: string;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

interface PaymentAttemptCreateData {
  paymentId: number;
  attemptNumber: number;
  status: string;
  idempotencyKey: string;
  provider: string;
}

export interface StockReservationRecord {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface StockReservationCreateData {
  orderId: number;
  productId: number;
  quantity: number;
  status: string;
  expiresAt: Date;
}

interface OrderItemRecord {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  price: number;
}

interface OrderItemBrief {
  productId: number;
  quantity: number;
  price: number;
}

interface OrderItemCreateData {
  orderId: number;
  productId: number;
  quantity: number;
  price: number;
}

export interface TxClient {
  product: {
    findFirst: (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => Promise<{ id: number; price: number } | null>;
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
    update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ id: number; stock: number }>;
  };
  order: {
    create: (args: { data: Record<string, unknown> }) => Promise<{ id: number; userId: number }>;
  };
  user: {
    findUnique: (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => Promise<{ id: number } | null>;
  };
}

export interface NewModelClient {
  payment: {
    create: (args: { data: PaymentCreateData }) => Promise<PaymentRecord>;
    findUnique: (args: { where: Record<string, unknown> }) => Promise<PaymentRecord | null>;
    update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<PaymentRecord>;
  };
  paymentAttempt: {
    create: (args: { data: PaymentAttemptCreateData }) => Promise<PaymentAttemptRecord>;
    findUnique: (args: { where: Record<string, unknown> }) => Promise<PaymentAttemptRecord | null>;
    update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<PaymentAttemptRecord>;
    findFirst: (args: { where: Record<string, unknown>; orderBy?: Record<string, unknown> }) => Promise<PaymentAttemptRecord | null>;
  };
  stockReservation: {
    create: (args: { data: StockReservationCreateData }) => Promise<StockReservationRecord>;
    findMany: (args: { where: Record<string, unknown>; include?: Record<string, unknown> }) => Promise<StockReservationRecord[]>;
    update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<StockReservationRecord>;
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
  };
  orderItem: {
    create: (args: { data: OrderItemCreateData }) => Promise<OrderItemRecord>;
    createMany: (args: { data: OrderItemCreateData[] }) => Promise<{ count: number }>;
  };
  product: {
    findFirst: (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => Promise<{ id: number; price: number } | null>;
    updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
    update: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ id: number; stock: number }>;
  };
  order: {
    create: (args: { data: Record<string, unknown> }) => Promise<{ id: number; userId: number }>;
    findUnique: (args: { where: Record<string, unknown>; include?: Record<string, unknown> }) => Promise<{ id: number; userId: number; items: OrderItemBrief[]; shippingName: string | null; shippingPhone: string | null; shippingAddress: string | null; shippingCity: string | null; shippingPostalCode: string | null } | null>;
  };
  user: {
    findUnique: (args: { where: Record<string, unknown>; select: Record<string, unknown> }) => Promise<{ id: number } | null>;
  };
  $queryRaw: (query: TemplateStringsArray, ...params: unknown[]) => Promise<unknown>;
  $transaction: <T>(
    fn: (tx: TxClient) => Promise<T>
  ) => Promise<T>;
}

export function nm(client: unknown): NewModelClient {
  return client as unknown as NewModelClient;
}

export class CheckoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckoutError";
  }
}

/** Normalize cart items so ordering cannot cause a false mismatch. */
export function normalizeCheckoutItems(
  items: { productId: number; quantity: number }[]
): { productId: number; quantity: number }[] {
  return [...items].sort((a, b) => a.productId - b.productId);
}

/** Compare two normalized item lists for product/quantity equality. */
export function checkoutItemsEqual(
  a: { productId: number; quantity: number }[],
  b: { productId: number; quantity: number }[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].productId !== b[i].productId || a[i].quantity !== b[i].quantity) {
      return false;
    }
  }
  return true;
}

export type ReservationAction =
  | { kind: "skip"; reservation: StockReservationRecord }
  | { kind: "extend"; reservation: StockReservationRecord }
  | { kind: "deduct-and-reactivate"; reservation: StockReservationRecord };

/**
 * Compute the correct stock-reservation action for a retry.
 *
 * Rules:
 * - CONSUMED: never touched again.
 * - ACTIVE and unexpired: still valid — skip (stock already deducted).
 * - ACTIVE but expired: stock was already deducted (ACTIVE means deducted);
 *   only extend the expiry, do NOT deduct again.
 * - RELEASED: stock was restored — must deduct again and reactivate.
 */
export function computeReservationActions(
  reservations: StockReservationRecord[],
  now: Date
): ReservationAction[] {
  return reservations.map((r) => {
    if (r.status === "CONSUMED") {
      return { kind: "skip", reservation: r };
    }
    if (r.status === "ACTIVE") {
      if (r.expiresAt > now) {
        return { kind: "skip", reservation: r };
      }
      return { kind: "extend", reservation: r };
    }
    // RELEASED (or any other non-CONSUMED, non-ACTIVE status)
    return { kind: "deduct-and-reactivate", reservation: r };
  });
}

/**
 * Resolve a PENDING payment attempt via the shared orchestration service.
 * The service handles FOR UPDATE locking, provider invocation outside the
 * transaction, and atomic state transitions. Kept as a thin wrapper for
 * call sites that need the resolved attempt and payment status.
 */
async function resolvePendingAttempt(
  db: unknown,
  attemptId: number,
  paymentId: number,
  orderId: number,
  key: string,
  total: number
): Promise<ResolvedAttempt> {
  return resolvePaymentAttempt(db, attemptId, paymentId, orderId, key, total);
}

export async function checkout(
  userId: number,
  items: { productId: number; quantity: number }[],
  shipping: ShippingInfo,
  options: CheckoutOptions = {},
  deps: { db?: unknown } = {}
) {
  const { paymentMethod = "COD", idempotencyKey: providedKey } = options;
  const db = deps.db ?? prisma;

  const parsed = checkoutSchema.safeParse({
    items,
    shipping,
    paymentMethod,
    idempotencyKey: providedKey,
  });
  if (!parsed.success) {
    throw new CheckoutError("Invalid checkout data");
  }

  const validatedItems = normalizeCheckoutItems(parsed.data.items);
  const method = parsed.data.paymentMethod;
  const key = parsed.data.idempotencyKey ?? crypto.randomUUID();

  // Idempotent checkout: same checkout key already created an order +
  // payment. Return it instead of duplicating, after verifying the order
  // belongs to the requesting user AND the checkout data matches.
  if (key) {
    const existing = await nm(db).payment.findUnique({
      where: { checkoutKey: key },
    });
    if (existing) {
      const order = await nm(db).order.findUnique({
        where: { id: existing.orderId },
        include: {
          items: {
            select: { productId: true, quantity: true, price: true },
            orderBy: { productId: "asc" },
          },
        },
      });
      if (order && order.userId === userId) {
        const existingItems = (order.items as OrderItemBrief[]).map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        }));
        const currentItems = validatedItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        }));
        const itemsMatch = checkoutItemsEqual(existingItems, currentItems);
        const shippingMatch =
          order.shippingName === shipping.name &&
          order.shippingPhone === shipping.phone &&
          order.shippingAddress === shipping.address &&
          order.shippingCity === shipping.city &&
          order.shippingPostalCode === shipping.postalCode;
        if (itemsMatch && shippingMatch && existing.method === method) {
          // Recover any interrupted PENDING attempt for this payment before
          // reporting an idempotent duplicate. This handles the case where the
          // initial checkout created the order/payment/attempt but the process
          // stopped before the provider call completed.
          const existingAttempt = await nm(db).paymentAttempt.findFirst({
            where: { paymentId: existing.id, status: "PENDING" },
            orderBy: { attemptNumber: "desc" },
          });
          if (existingAttempt && method === "MOCK_CARD") {
            await resolvePendingAttempt(
              db,
              existingAttempt.id,
              existing.id,
              existing.orderId,
              key,
              existing.amount
            );
            const freshPayment = await nm(db).payment.findUnique({
              where: { id: existing.id },
            });
            const freshAttempt = await nm(db).paymentAttempt.findUnique({
              where: { id: existingAttempt.id },
            });
            return {
              order,
              payment: freshPayment,
              paymentStatus: freshPayment?.status ?? null,
              attempt: freshAttempt,
              idempotentDuplicate: true,
            };
          }
          const existingPayment = await nm(db).payment.findUnique({
            where: { id: existing.id },
          });
          return {
            order,
            payment: existingPayment,
            paymentStatus: existingPayment?.status ?? null,
            attempt: null,
            idempotentDuplicate: true,
          };
        }
        // Same key, different checkout data — reject safely.
        throw new CheckoutError(
          "Checkout key already in use for a different order"
        );
      }
      // Key exists but order doesn't belong to this user — don't reveal info.
      throw new CheckoutError("Checkout key already in use for a different order");
    }
  }

  type Created = {
    order: { id: number; userId: number };
    payment: PaymentRecord;
    attempt: PaymentAttemptRecord | null;
    method: string;
    total: number;
    key: string;
  };

  let created: Created | null = null;
  try {
    created = await nm(db).$transaction(async (tx) => {
      const tdb = nm(tx);
      const productEntries: Array<{
        id: number;
        price: number;
        quantity: number;
      }> = [];

      for (const item of validatedItems) {
        const product = await tx.product.findFirst({
          where: {
            id: item.productId,
            stock: { gte: item.quantity },
          },
          select: { id: true, price: true },
        });
        if (!product) {
          throw new CheckoutError("Product not found or insufficient stock");
        }
        productEntries.push({ ...product, quantity: item.quantity });
      }

      const total = productEntries.reduce(
        (sum, cur) => sum + cur.price * cur.quantity,
        0
      );

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!user) {
        throw new CheckoutError("User not found");
      }

      const order = await tx.order.create({
        data: {
          userId,
          total,
          shippingName: shipping.name,
          shippingPhone: shipping.phone,
          shippingAddress: shipping.address,
          shippingCity: shipping.city,
          shippingPostalCode: shipping.postalCode,
        },
      });

      // Create OrderItems with server-derived prices.
      await tdb.orderItem.createMany({
        data: productEntries.map((entry) => ({
          orderId: order.id,
          productId: entry.id,
          quantity: entry.quantity,
          price: entry.price,
        })),
      });

      // One Payment per Order. checkoutKey is the checkout idempotency key.
      const payment = await tdb.payment.create({
        data: {
          orderId: order.id,
          method,
          status: "PENDING",
          amount: total,
          ...(key ? { checkoutKey: key } : {}),
        },
      });

      let attempt: PaymentAttemptRecord | null = null;

      if (method === "MOCK_CARD") {
        attempt = await tdb.paymentAttempt.create({
          data: {
            paymentId: payment.id,
            attemptNumber: 1,
            status: "PENDING",
            idempotencyKey: key,
            provider: "MOCK_CARD",
          },
        });
      }

      for (const entry of productEntries) {
        const stockUpdate = await tx.product.updateMany({
          where: {
            id: entry.id,
            stock: { gte: entry.quantity },
          },
          data: {
            stock: {
              decrement: entry.quantity,
            },
          },
        });

        if (stockUpdate.count === 0) {
          throw new CheckoutError("Product not found or insufficient stock");
        }

        await tdb.stockReservation.create({
          data: {
            orderId: order.id,
            productId: entry.id,
            quantity: entry.quantity,
            status: "ACTIVE",
            expiresAt: new Date(Date.now() + RESERVATION_TTL_MS),
          },
        });

        // COD: committed inventory allocation — consume immediately. Payment
        // stays PENDING until the fulfillment lifecycle handles it.
        if (method === "COD") {
          await tdb.stockReservation.update({
            where: { orderId: order.id, productId: entry.id },
            data: { status: "CONSUMED" },
          });
        }
      }

      return { order, payment, attempt, method, total, key };
    });
  } catch (error) {
    const prismaError = error as { code?: string };
    if (prismaError.code === "P2002" && key) {
      // Concurrent duplicate: a unique constraint (checkoutKey or attempt
      // idempotencyKey) was violated. Retrieve the existing order/payment by
      // checkout key and verify ownership AND the full payload before
      // replaying. A conflicting key must never return an unrelated order.
      const existing = await nm(db).payment.findUnique({
        where: { checkoutKey: key },
      });
      if (existing) {
        const order = await nm(db).order.findUnique({
          where: { id: existing.orderId },
          include: {
            items: {
              select: { productId: true, quantity: true },
              orderBy: { productId: "asc" },
            },
          },
        });
        const ownershipAndMethod =
          !!order && order.userId === userId && existing.method === method;
        const existingItems = order
          ? (order.items as OrderItemBrief[]).map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            }))
          : [];
        const currentItems = validatedItems.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        }));
        const itemsMatch = checkoutItemsEqual(existingItems, currentItems);
        const shippingMatch =
          !!order &&
          order.shippingName === shipping.name &&
          order.shippingPhone === shipping.phone &&
          order.shippingAddress === shipping.address &&
          order.shippingCity === shipping.city &&
          order.shippingPostalCode === shipping.postalCode;

        if (ownershipAndMethod && itemsMatch && shippingMatch) {
          // Recover any interrupted PENDING attempt for this payment before
          // reporting an idempotent duplicate.
          const existingAttempt = await nm(db).paymentAttempt.findFirst({
            where: { paymentId: existing.id, status: "PENDING" },
            orderBy: { attemptNumber: "desc" },
          });
          if (existingAttempt && method === "MOCK_CARD") {
            await resolvePendingAttempt(
              db,
              existingAttempt.id,
              existing.id,
              existing.orderId,
              key,
              existing.amount
            );
            const freshPayment = await nm(db).payment.findUnique({
              where: { id: existing.id },
            });
            const freshAttempt = await nm(db).paymentAttempt.findUnique({
              where: { id: existingAttempt.id },
            });
            return {
              order,
              payment: freshPayment,
              paymentStatus: freshPayment?.status ?? null,
              attempt: freshAttempt,
              idempotentDuplicate: true,
            };
          }
          const existingPayment = await nm(db).payment.findUnique({
            where: { id: existing.id },
          });
          return {
            order,
            payment: existingPayment,
            paymentStatus: existingPayment?.status ?? null,
            attempt: null,
            idempotentDuplicate: true,
          };
        }

        // Existing payment does not match this checkout (wrong user, method,
        // items, quantities, or shipping): reject safely as a conflict rather
        // than returning an unrelated order or leaking a raw P2002.
        throw new CheckoutError(
          "Checkout key already in use for a different order"
        );
      }
      // P2002 but no payment carries this checkoutKey (e.g. an attempt
      // idempotencyKey collision): rethrow the original constraint error.
    }
    throw error;
  }

  if (!created) {
    throw new CheckoutError("Checkout failed");
  }

  if (created.method === "COD") {
    return {
      order: created.order,
      payment: created.payment,
      paymentStatus: "PENDING",
      attempt: null,
      idempotentDuplicate: false,
    };
  }

  // MOCK_CARD path always has an attempt created in the transaction.
  if (!created.attempt) {
    throw new CheckoutError("Payment attempt not found");
  }
  const attemptId = created.attempt.id;

  // MOCK_CARD: provider call and atomic resolution are handled by the shared
  // orchestration service, which runs the provider outside any DB transaction
  // and uses FOR UPDATE locking to serialize concurrent resolvers.
  const resolved = await resolvePaymentAttempt(
    db,
    attemptId,
    created.payment.id,
    created.order.id,
    created.key,
    created.total
  );

  const freshPayment = await nm(db).payment.findUnique({
    where: { id: created.payment.id },
  });
  const freshAttempt = await nm(db).paymentAttempt.findFirst({
    where: { paymentId: created.payment.id },
    orderBy: { attemptNumber: "desc" },
  });

  return {
    order: created.order,
    payment: freshPayment,
    paymentStatus: resolved.paymentStatus ?? freshPayment?.status ?? null,
    attempt: freshAttempt ?? resolved.attempt ?? null,
    idempotentDuplicate: false,
  };
}
