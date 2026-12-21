import { test } from "node:test";
import assert from "node:assert/strict";
import { handleCheckoutRequest } from "../app/lib/checkout-handler.ts";
import {
  buildCheckoutResponse,
  shouldAdvanceCheckout,
  type CheckoutResult,
} from "../app/lib/checkout-response.ts";

// ---------------------------------------------------------------------------
// Mock DB harness (same contract as tests/checkout-reliability.test.ts).
// Supports the MOCK_CARD orchestration path (FOR UPDATE no-op, sync $transaction)
// and the COD path. The injected `db` replaces the real Prisma client, so no
// live connection is made for these handler tests.
// ---------------------------------------------------------------------------

type MockProduct = { id: number; price: number; stock: number };
type MockReservation = {
  id: number;
  orderId: number;
  productId: number;
  quantity: number;
  status: string;
  expiresAt: Date;
};
type MockPayment = {
  id: number;
  orderId: number;
  method: string;
  status: string;
  amount: number;
  checkoutKey: string | null;
};
type MockAttempt = {
  id: number;
  paymentId: number;
  attemptNumber: number;
  status: string;
  idempotencyKey: string;
  provider: string;
  failureReason?: string;
};
type MockOrder = {
  id: number;
  userId: number;
  shippingName?: string;
  shippingPhone?: string;
  shippingAddress?: string;
  shippingCity?: string;
  shippingPostalCode?: string;
  items?: any[];
};

function makeMockDb(overrides: {
  products?: MockProduct[];
  payments?: MockPayment[];
  attempts?: MockAttempt[];
  reservations?: MockReservation[];
  orders?: MockOrder[];
}) {
  const products = new Map(overrides.products?.map((p) => [p.id, p]) ?? []);
  const payments = new Map(overrides.payments?.map((p) => [p.id, p]) ?? []);
  const attempts = new Map(overrides.attempts?.map((a) => [a.id, a]) ?? []);
  const reservations = new Map(
    overrides.reservations?.map((r) => [r.id, r]) ?? []
  );
  const orders = new Map<number, MockOrder>(
    overrides.orders?.map((o) => [o.id, o]) ?? []
  );
  const orderItems = new Map<number, any[]>();

  let paymentCreateCalls = 0;
  let attemptCreateCalls = 0;

  const product = {
    async findFirst(args: any) {
      const id = Number(args.where.id);
      const qty = Number(args.where.stock?.gte ?? 0);
      const p = products.get(id);
      if (!p || p.stock < qty) return null;
      return { id: p.id, price: p.price };
    },
    async updateMany(args: any) {
      const id = Number(args.where.id);
      const gte = Number(args.where.stock?.gte ?? 0);
      const p = products.get(id);
      if (!p || p.stock < gte) return { count: 0 };
      const decrement = Number(args.data.stock?.decrement ?? 0);
      const increment = Number(args.data.stock?.increment ?? 0);
      p.stock = Math.max(0, p.stock + increment - decrement);
      return { count: 1 };
    },
    async update(args: any) {
      const id = Number(args.where.id);
      const p = products.get(id);
      if (!p) throw new Error("not found");
      p.stock += Number(args.data.stock?.increment ?? 0);
      return p;
    },
  };

  const order = {
    async create(args: any) {
      const id = (orders.size || 0) + 1000;
      const d = args.data;
      orders.set(id, {
        id,
        userId: Number(d.userId),
        shippingName: d.shippingName,
        shippingPhone: d.shippingPhone,
        shippingAddress: d.shippingAddress,
        shippingCity: d.shippingCity,
        shippingPostalCode: d.shippingPostalCode,
        items: [],
      });
      return { id, userId: Number(d.userId) };
    },
    async findUnique(args: any) {
      const id = Number(args.where.id);
      const o = orders.get(id);
      if (!o) return null;
      const result: any = {
        id,
        userId: o.userId,
        shippingName: o.shippingName,
        shippingPhone: o.shippingPhone,
        shippingAddress: o.shippingAddress,
        shippingCity: o.shippingCity,
        shippingPostalCode: o.shippingPostalCode,
      };
      if (args.include?.items) {
        const stored = orderItems.get(id) || o.items || [];
        result.items = stored.map((it: any) => ({
          productId: it.productId,
          quantity: it.quantity,
          price: it.price,
        }));
      }
      return result;
    },
  };

  const user = {
    async findUnique(args: any) {
      return Number(args.where.id) > 0 ? { id: Number(args.where.id) } : null;
    },
  };

  const orderItem = {
    async createMany(args: any) {
      const items = args.data as any[];
      const orderId = Number(items[0]?.orderId ?? 0);
      const existing = orderItems.get(orderId) ?? [];
      existing.push(
        ...items.map((it) => ({
          productId: it.productId,
          quantity: it.quantity,
          price: it.price,
        }))
      );
      orderItems.set(orderId, existing);
      return { count: items.length };
    },
  };

  const payment = {
    async create(args: any) {
      if (args.data.checkoutKey) {
        const existing = [...payments.values()].find(
          (p) => p.checkoutKey === args.data.checkoutKey
        );
        if (existing) {
          const err: any = new Error("Unique constraint");
          err.code = "P2002";
          err.meta = { target: ["checkoutKey"] };
          throw err;
        }
      }
      paymentCreateCalls++;
      const id = (payments.size || 0) + 2000;
      const p: MockPayment = {
        id,
        orderId: Number(args.data.orderId),
        method: args.data.method,
        status: args.data.status ?? "PENDING",
        amount: Number(args.data.amount ?? 0),
        checkoutKey: args.data.checkoutKey ?? null,
      };
      payments.set(id, p);
      return p;
    },
    async findUnique(args: any) {
      if (args.where.checkoutKey !== undefined) {
        const key = args.where.checkoutKey;
        return [...payments.values()].find((p) => p.checkoutKey === key) ?? null;
      }
      return payments.get(Number(args.where.id)) ?? null;
    },
    async update(args: any) {
      const p = payments.get(Number(args.where.id));
      if (!p) throw new Error("payment not found");
      if (args.data.status !== undefined) p.status = args.data.status;
      return p;
    },
  };

  const paymentAttempt = {
    async create(args: any) {
      attemptCreateCalls++;
      const id = (attempts.size || 0) + 3000;
      const a: MockAttempt = {
        id,
        paymentId: Number(args.data.paymentId),
        attemptNumber: Number(args.data.attemptNumber),
        status: args.data.status,
        idempotencyKey: args.data.idempotencyKey,
        provider: args.data.provider,
      };
      attempts.set(id, a);
      return a;
    },
    async findUnique(args: any) {
      return attempts.get(Number(args.where.id)) ?? null;
    },
    async findFirst(args: any) {
      return (
        [...attempts.values()].find((a) => {
          for (const [k, v] of Object.entries(args.where)) {
            if ((a as any)[k] !== v) return false;
          }
          return true;
        }) ?? null
      );
    },
    async update(args: any) {
      const a = attempts.get(Number(args.where.id));
      if (!a) throw new Error("attempt not found");
      if (args.data.status !== undefined) a.status = args.data.status;
      if (args.data.failureReason !== undefined)
        a.failureReason = args.data.failureReason;
      return a;
    },
  };

  const stockReservation = {
    async findMany(args: any) {
      return [...reservations.values()].filter((r) => {
        for (const [k, v] of Object.entries(args.where)) {
          if ((r as any)[k] !== v) return false;
        }
        return true;
      });
    },
    async create(args: any) {
      const id = (reservations.size || 0) + 4000;
      const r: MockReservation = {
        id,
        orderId: Number(args.data.orderId),
        productId: Number(args.data.productId),
        quantity: Number(args.data.quantity),
        status: args.data.status,
        expiresAt: args.data.expiresAt,
      };
      reservations.set(id, r);
      return r;
    },
    async update(args: any) {
      let r: MockReservation | undefined;
      if (args.where.id !== undefined) r = reservations.get(Number(args.where.id));
      else if (args.where.orderId !== undefined && args.where.productId !== undefined)
        r = [...reservations.values()].find(
          (x) =>
            x.orderId === Number(args.where.orderId) &&
            x.productId === Number(args.where.productId)
        );
      if (!r) throw new Error("reservation not found");
      if (args.data.status !== undefined) r.status = args.data.status;
      if (args.data.expiresAt !== undefined) r.expiresAt = args.data.expiresAt;
      return r;
    },
    async updateMany(args: any) {
      let count = 0;
      for (const r of [...reservations.values()]) {
        let match = true;
        for (const [k, v] of Object.entries(args.where))
          if ((r as any)[k] !== v) match = false;
        if (!match) continue;
        if (args.data.status !== undefined) r.status = args.data.status;
        count++;
      }
      return { count };
    },
  };

  const txClient = {
    product,
    order,
    user,
    orderItem,
    payment,
    paymentAttempt,
    stockReservation,
    $queryRaw: async () => [],
  } as any;

  return {
    product,
    order,
    user,
    orderItem,
    payment,
    paymentAttempt,
    stockReservation,
    $queryRaw: async () => [],
    get calls() {
      return { paymentCreate: paymentCreateCalls, attemptCreate: attemptCreateCalls };
    },
    getPayments() {
      return [...payments.values()];
    },
    getAttempts() {
      return [...attempts.values()];
    },
    getReservations() {
      return [...reservations.values()];
    },
    getProducts() {
      return [...products.values()];
    },
    getOrders() {
      return [...orders.values()];
    },
    async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      return fn(txClient);
    },
  };
}

const SHIPPING = {
  name: "Ada",
  phone: "03001234567",
  address: "123 Street",
  city: "Lahore",
  postalCode: "54000",
};

function okResult(overrides: Partial<CheckoutResult> = {}): CheckoutResult {
  return {
    order: { id: 1, userId: 1 },
    payment: { id: 10, orderId: 1, method: "MOCK_CARD", status: "PAID", amount: 10 },
    paymentStatus: "PAID",
    attempt: { id: 30, paymentId: 10, status: "SUCCEEDED" },
    idempotentDuplicate: false,
    ...overrides,
  };
}

// ===== Pure response-mapping tests =====

test("buildCheckoutResponse: PAID returns 201 with success message", () => {
  const res = buildCheckoutResponse(okResult({ paymentStatus: "PAID" }));
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.message, "Checkout successful");
  assert.strictEqual(res.body.paymentStatus, "PAID");
});

test("buildCheckoutResponse: FAILED returns 402 and preserves order/payment/attempt + retryable", () => {
  const result = okResult({
    paymentStatus: "FAILED",
    payment: { id: 10, orderId: 1, method: "MOCK_CARD", status: "FAILED", amount: 10 },
    attempt: { id: 30, paymentId: 10, status: "FAILED", failureReason: "declined" },
  });
  const res = buildCheckoutResponse(result);
  assert.strictEqual(res.status, 402);
  assert.strictEqual(res.body.error, "Payment failed");
  assert.strictEqual(res.body.retryable, true);
  // Created order/payment/attempt preserved for retry/recovery.
  assert.deepEqual(res.body.order, { id: 1, userId: 1 });
  assert.deepEqual(res.body.payment, {
    id: 10,
    orderId: 1,
    method: "MOCK_CARD",
    status: "FAILED",
    amount: 10,
  });
  assert.deepEqual(res.body.attempt, {
    id: 30,
    paymentId: 10,
    status: "FAILED",
    failureReason: "declined",
  });
  assert.strictEqual(res.body.paymentStatus, "FAILED");
});

test("buildCheckoutResponse: PENDING returns 201 (UNKNOWN never converted to FAILED)", () => {
  const res = buildCheckoutResponse(
    okResult({
      paymentStatus: "PENDING",
      attempt: { id: 30, paymentId: 10, status: "PENDING", failureReason: "UNKNOWN: timeout" },
    })
  );
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.paymentStatus, "PENDING");
  assert.ok(!("error" in res.body));
});

test("shouldAdvanceCheckout: advances only 201 with a non-FAILED status", () => {
  assert.strictEqual(shouldAdvanceCheckout(201, "PAID"), true);
  assert.strictEqual(shouldAdvanceCheckout(201, "PENDING"), true);
  assert.strictEqual(shouldAdvanceCheckout(201, "FAILED"), false);
  assert.strictEqual(shouldAdvanceCheckout(402, "FAILED"), false);
  assert.strictEqual(shouldAdvanceCheckout(500, null), false);
  assert.strictEqual(shouldAdvanceCheckout(201, null), false);
});

// ===== Handler-level tests (real checkout logic + mock db) =====

test("handleCheckoutRequest: COD returns 201 PENDING with no attempt", async () => {
  const db = makeMockDb({ products: [{ id: 1, price: 10, stock: 100 }] });
  const res = await handleCheckoutRequest(
    1,
    { items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, paymentMethod: "COD", idempotencyKey: "cod-key-1" },
    { db }
  );
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.paymentStatus, "PENDING");
  assert.strictEqual(res.body.attempt, null);
  assert.strictEqual(res.body.idempotentDuplicate, false);
  assert.strictEqual(db.calls.paymentCreate, 1);
});

test("handleCheckoutRequest: MOCK_CARD success returns 201 PAID", async () => {
  const db = makeMockDb({ products: [{ id: 1, price: 10, stock: 100 }] });
  const previous = process.env.MOCK_CARD_FORCE_OUTCOME;
  process.env.MOCK_CARD_FORCE_OUTCOME = "success";
  try {
    const res = await handleCheckoutRequest(
      1,
      { items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, paymentMethod: "MOCK_CARD", idempotencyKey: "ok-key-1" },
      { db }
    );
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.paymentStatus, "PAID");
    assert.strictEqual((res.body.attempt as any).status, "SUCCEEDED");
  } finally {
    if (previous === undefined) delete process.env.MOCK_CARD_FORCE_OUTCOME;
    else process.env.MOCK_CARD_FORCE_OUTCOME = previous;
  }
});

test("handleCheckoutRequest: MOCK_CARD definitive failure returns 402 preserving order/payment/attempt", async () => {
  const db = makeMockDb({ products: [{ id: 1, price: 10, stock: 100 }] });
  const previous = process.env.MOCK_CARD_FORCE_OUTCOME;
  process.env.MOCK_CARD_FORCE_OUTCOME = "failure";
  try {
    const res = await handleCheckoutRequest(
      1,
      { items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, paymentMethod: "MOCK_CARD", idempotencyKey: "fail-key-1" },
      { db }
    );
    assert.strictEqual(res.status, 402);
    assert.strictEqual(res.body.paymentStatus, "FAILED");
    assert.strictEqual(res.body.retryable, true);
    assert.ok(res.body.order, "order preserved");
    assert.ok(res.body.payment, "payment preserved");
    assert.ok(res.body.attempt, "attempt preserved");
    assert.strictEqual((res.body.attempt as any).status, "FAILED");
    // Exactly one order/payment/attempt created (no duplicate).
    assert.strictEqual(db.calls.paymentCreate, 1);
    assert.strictEqual(db.calls.attemptCreate, 1);
  } finally {
    if (previous === undefined) delete process.env.MOCK_CARD_FORCE_OUTCOME;
    else process.env.MOCK_CARD_FORCE_OUTCOME = previous;
  }
});

test("handleCheckoutRequest: MOCK_CARD timeout returns 201 PENDING (unknown, not FAILED)", async () => {
  const db = makeMockDb({ products: [{ id: 1, price: 10, stock: 100 }] });
  const previous = process.env.MOCK_CARD_FORCE_OUTCOME;
  process.env.MOCK_CARD_FORCE_OUTCOME = "timeout";
  try {
    const res = await handleCheckoutRequest(
      1,
      { items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, paymentMethod: "MOCK_CARD", idempotencyKey: "timeout-key-1" },
      { db }
    );
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.body.paymentStatus, "PENDING");
    assert.strictEqual((res.body.attempt as any).status, "PENDING");
    assert.ok(String((res.body.attempt as any).failureReason ?? "").startsWith("UNKNOWN:"));
    assert.ok(!("retryable" in (res.body as object)));
  } finally {
    if (previous === undefined) delete process.env.MOCK_CARD_FORCE_OUTCOME;
    else process.env.MOCK_CARD_FORCE_OUTCOME = previous;
  }
});

test("handleCheckoutRequest: invalid body returns 400", async () => {
  const db = makeMockDb({ products: [{ id: 1, price: 10, stock: 100 }] });
  const res = await handleCheckoutRequest(1, { items: "not-array" }, { db });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error, "Invalid checkout data");
});

test("handleCheckoutRequest: idempotent duplicate FAILED returns 402 preserving order/payment (no new attempt)", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 100 }],
    orders: [
      {
        id: 1000,
        userId: 1,
        shippingName: SHIPPING.name,
        shippingPhone: SHIPPING.phone,
        shippingAddress: SHIPPING.address,
        shippingCity: SHIPPING.city,
        shippingPostalCode: SHIPPING.postalCode,
        items: [{ productId: 1, quantity: 1, price: 10 }],
      },
    ],
    payments: [
      {
        id: 2000,
        orderId: 1000,
        method: "MOCK_CARD",
        status: "FAILED",
        amount: 10,
        checkoutKey: "dup-fail-key",
      },
    ],
    attempts: [],
  });
  const res = await handleCheckoutRequest(
    1,
    { items: [{ productId: 1, quantity: 1 }], shipping: SHIPPING, paymentMethod: "MOCK_CARD", idempotencyKey: "dup-fail-key" },
    { db }
  );
  assert.strictEqual(res.status, 402);
  assert.strictEqual(res.body.paymentStatus, "FAILED");
  assert.strictEqual(res.body.idempotentDuplicate, true);
  assert.strictEqual((res.body.order as any).id, 1000);
  assert.strictEqual((res.body.payment as any).status, "FAILED");
  assert.strictEqual(res.body.attempt, null);
  assert.strictEqual(db.calls.paymentCreate, 0);
  assert.strictEqual(db.calls.attemptCreate, 0);
});