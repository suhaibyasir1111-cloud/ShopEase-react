// Test harness with a loose mock DB: model stubs intentionally use `any`
// for flexible argument handling across checkout/payment operations.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test } from "node:test";
import assert from "node:assert";
import {
  normalizeCheckoutItems,
  checkoutItemsEqual,
  computeReservationActions,
} from "../app/lib/checkout.ts";
import { CheckoutError } from "../app/lib/checkout.ts";

type MockProduct = {
  id: number;
  price: number;
  stock: number;
};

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
  const attempts = new Map(
    overrides.attempts?.map((a) => [a.id, a]) ?? []
  );
  const reservations = new Map(
    overrides.reservations?.map((r) => [r.id, r]) ?? []
  );
  const orders = new Map<number, MockOrder>(
    overrides.orders?.map((o) => [o.id, o]) ?? []
  );

  let paymentCreateCalls = 0;
  let attemptCreateCalls = 0;
  let reservationCreateCalls = 0;
  let txCalls = 0;

  const product = {
    async findFirst(args: {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    }) {
      const id = Number(args.where.id);
      const qty = Number((args.where.stock as { gte?: number })?.gte ?? 0);
      const p = products.get(id);
      if (!p || p.stock < qty) return null;
      return { id: p.id, price: p.price };
    },
    async updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) {
      const id = Number(args.where.id);
      const gte = Number((args.where.stock as { gte?: number })?.gte ?? 0);
      const p = products.get(id);
      if (!p || p.stock < gte) return { count: 0 };
      const decrement = Number((args.data.stock as any)?.decrement ?? 0);
      const increment = Number((args.data.stock as any)?.increment ?? 0);
      p.stock = Math.max(0, p.stock + increment - decrement);
      return { count: 1 };
    },
    async update(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }) {
      const id = Number(args.where.id);
      const p = products.get(id);
      if (!p) throw new Error("not found");
      const increment = Number((args.data.stock as any)?.increment ?? 0);
      p.stock += increment;
      return p;
    },
  };

  const order = {
    async create(args: { data: Record<string, unknown> }) {
      const id = (orders.size || 0) + 1000;
      const d: any = args.data;
      orders.set(id, {
        id,
        userId: Number(args.data.userId),
        shippingName: d.shippingName,
        shippingPhone: d.shippingPhone,
        shippingAddress: d.shippingAddress,
        shippingCity: d.shippingCity,
        shippingPostalCode: d.shippingPostalCode,
        items: [],
      });
      return { id, userId: Number(args.data.userId) };
    },
    async findUnique(args: {
      where: Record<string, unknown>;
      include?: Record<string, unknown>;
    }) {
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
        const storedItems = orderItems.get(id) || o.items || [];
        result.items = storedItems.map((it: any) => ({
          productId: it.productId,
          quantity: it.quantity,
          price: it.price,
        }));
      }
      return result;
    },
  };

  const orderItems = new Map<number, any[]>();

  const user = {
    async findUnique(args: {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    }) {
      if (Number(args.where.id) > 0) return { id: Number(args.where.id) };
      return null;
    },
  };

  const orderItem = {
    async createMany(args: { data: any[] }) {
      const items = args.data as any[];
      const orderId = Number(items[0]?.orderId ?? 0);
      const existing = orderItems.get(orderId) ?? [];
      existing.push(...items.map((it: any) => ({
        productId: it.productId,
        quantity: it.quantity,
        price: it.price,
      })));
      orderItems.set(orderId, existing);
      return { count: items.length };
    },
  };

  const payment = {
    async create(args: { data: any }) {
      // Simulate unique checkoutKey constraint: P2002 on duplicate key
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
    async findUnique(args: { where: Record<string, unknown> }) {
      if (args.where.checkoutKey !== undefined) {
        const key = args.where.checkoutKey;
        return (
          [...payments.values()].find((p) => p.checkoutKey === key) ?? null
        );
      }
      const id = Number(args.where.id);
      return payments.get(id) ?? null;
    },
    async update(args: { where: Record<string, unknown>; data: any }) {
      const id = Number(args.where.id);
      const p = payments.get(id);
      if (!p) throw new Error("payment not found");
      if (args.data.status !== undefined) p.status = args.data.status;
      return p;
    },
  };

  const paymentAttempt = {
    async create(args: { data: any }) {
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
    async findUnique(args: { where: Record<string, unknown> }) {
      const id = Number(args.where.id);
      return attempts.get(id) ?? null;
    },
    async findFirst(args: { where: Record<string, unknown> }) {
      return (
        [...attempts.values()].find((a) => {
          for (const [k, v] of Object.entries(args.where)) {
            if ((a as any)[k] !== v) return false;
          }
          return true;
        }) ?? null
      );
    },
    async update(args: { where: Record<string, unknown>; data: any }) {
      const id = Number(args.where.id);
      const a = attempts.get(id);
      if (!a) throw new Error("attempt not found");
      if (args.data.status !== undefined) a.status = args.data.status;
      if (args.data.failureReason !== undefined)
        a.failureReason = args.data.failureReason;
      return a;
    },
  };

  const stockReservation = {
    async findMany(args: { where: Record<string, unknown> }) {
      return [...reservations.values()].filter((r) => {
        for (const [k, v] of Object.entries(args.where)) {
          if ((r as any)[k] !== v) return false;
        }
        return true;
      });
    },
    async create(args: { data: any }) {
      reservationCreateCalls++;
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
    async update(args: { where: Record<string, unknown>; data: any }) {
      let r: MockReservation | undefined;
      if (args.where.id !== undefined) {
        r = reservations.get(Number(args.where.id));
      } else if (args.where.orderId !== undefined && args.where.productId !== undefined) {
        r = [...reservations.values()].find(
          (x) => x.orderId === Number(args.where.orderId) && x.productId === Number(args.where.productId)
        );
      }
      if (!r) throw new Error("reservation not found");
      if (args.data.status !== undefined) r.status = args.data.status;
      if (args.data.expiresAt !== undefined)
        r.expiresAt = args.data.expiresAt;
      return r;
    },
    async updateMany(args: { where: Record<string, unknown>; data: any }) {
      let count = 0;
      for (const r of [...reservations.values()]) {
        let match = true;
        for (const [k, v] of Object.entries(args.where)) {
          if ((r as any)[k] !== v) match = false;
        }
        if (!match) continue;
        if (args.data.status !== undefined) r.status = args.data.status;
        if (args.data.expiresAt !== undefined) r.expiresAt = args.data.expiresAt;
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
      return {
        paymentCreate: paymentCreateCalls,
        attemptCreate: attemptCreateCalls,
        reservationCreate: reservationCreateCalls,
        tx: txCalls,
      };
    },
    getPayments() {
      return [...payments.values()];
    },
    getReservations() {
      return [...reservations.values()];
    },
    getAttempts() {
      return [...attempts.values()];
    },
    getProducts() {
      return [...products.values()];
    },
    getOrders() {
      return [...orders.values()];
    },
    async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      txCalls++;
      return fn(txClient);
    },
  };
}

function setupCheckoutDb(
  products: MockProduct[],
  orders: { id: number; userId: number }[] = []
) {
  return makeMockDb({
    products,
    orders: orders.map((o) => ({ id: o.id, userId: o.userId })),
  });
}

// ===== Pure function tests =====

test("normalizeCheckoutItems sorts by productId", () => {
  const result = normalizeCheckoutItems([
    { productId: 3, quantity: 1 },
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
  ]);
  assert.deepStrictEqual(result, [
    { productId: 1, quantity: 2 },
    { productId: 2, quantity: 1 },
    { productId: 3, quantity: 1 },
  ]);
});

test("checkoutItemsEqual ignores ordering", () => {
  const a = normalizeCheckoutItems([
    { productId: 1, quantity: 2 },
    { productId: 3, quantity: 1 },
  ]);
  const b = normalizeCheckoutItems([
    { productId: 3, quantity: 1 },
    { productId: 1, quantity: 2 },
  ]);
  assert.strictEqual(checkoutItemsEqual(a, b), true);
});

test("checkoutItemsEqual detects different quantities", () => {
  const a = normalizeCheckoutItems([{ productId: 1, quantity: 2 }]);
  const b = normalizeCheckoutItems([{ productId: 1, quantity: 3 }]);
  assert.strictEqual(checkoutItemsEqual(a, b), false);
});

test("computeReservationActions: CONSUMED skipped", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 2,
        status: "CONSUMED",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "skip");
});

test("computeReservationActions: ACTIVE unexpired skipped (no double deduction)", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 2,
        status: "ACTIVE",
        expiresAt: new Date(now.getTime() + 1000 * 60 * 30),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "skip");
});

test("computeReservationActions: ACTIVE expired extends only (no double deduction)", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 2,
        status: "ACTIVE",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "extend");
});

test("computeReservationActions: RELEASED deducts and reactivates", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 2,
        status: "RELEASED",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "deduct-and-reactivate");
});

test("computeReservationActions: mixed statuses handled independently", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 1,
        status: "CONSUMED",
        expiresAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 2,
        orderId: 1,
        productId: 2,
        quantity: 1,
        status: "ACTIVE",
        expiresAt: new Date(now.getTime() + 1000),
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 3,
        orderId: 1,
        productId: 3,
        quantity: 1,
        status: "RELEASED",
        expiresAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "skip");
  assert.strictEqual(actions[1].kind, "skip");
  assert.strictEqual(actions[2].kind, "deduct-and-reactivate");
});

// ===== Checkout idempotency tests =====

test("same checkout key + same payload returns existing order", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
    { id: 2, price: 20, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  const first = await checkout(
    1,
    [
      { productId: 2, quantity: 1 },
      { productId: 1, quantity: 3 },
    ],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-abc1" },
    { db }
  );

  assert.strictEqual(first.idempotentDuplicate, false);
  assert.strictEqual(db.calls.paymentCreate, 1);

  const second = await checkout(
    1,
    [
      { productId: 1, quantity: 3 },
      { productId: 2, quantity: 1 },
    ],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-abc1" },
    { db }
  );

  assert.strictEqual(second.idempotentDuplicate, true);
  assert.strictEqual(db.calls.paymentCreate, 1);
});

test("same checkout key + different payload returns conflict", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
    { id: 2, price: 20, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-xyz1" },
    { db }
  );

  await assert.rejects(
    () =>
      checkout(
        1,
        [{ productId: 2, quantity: 1 }],
        {
          name: "Ada",
          phone: "03001234567",
          address: "123 Street",
          city: "Lahore",
          postalCode: "54000",
        },
        { paymentMethod: "COD", idempotencyKey: "key-xyz1" },
        { db }
      ),
    (err: Error) => {
      assert.ok(err instanceof CheckoutError);
      assert.strictEqual(
        err.message,
        "Checkout key already in use for a different order"
      );
      return true;
    }
  );
});

test("different user with same key is rejected", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-user" },
    { db }
  );

  await assert.rejects(
    () =>
      checkout(
        2,
        [{ productId: 1, quantity: 1 }],
        {
          name: "Ada",
          phone: "03001234567",
          address: "123 Street",
          city: "Lahore",
          postalCode: "54000",
        },
        { paymentMethod: "COD", idempotencyKey: "key-user" },
        { db }
      ),
    (err: Error) => {
      assert.ok(err instanceof CheckoutError);
      return true;
    }
  );
});

test("P2002 concurrent duplicate with same payload replays safely", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-concurrent" },
    { db }
  );

  const second = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-concurrent" },
    { db }
  );

  assert.strictEqual(second.idempotentDuplicate, true);
  assert.strictEqual(db.calls.paymentCreate, 1);
});

test("server-derived prices never trust frontend", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 999, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  const result = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "COD", idempotencyKey: "key-price" },
    { db }
  );

  assert.strictEqual(result.payment!.amount, 999);
});

// ===== MOCK_CARD payment resolution tests =====

test("successful payment consumes ACTIVE reservations", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  const result = await checkout(
    1,
    [{ productId: 1, quantity: 2 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "MOCK_CARD", idempotencyKey: "key-success" },
    { db }
  );

  assert.strictEqual(result.paymentStatus, "PAID");
  // Reservations should be CONSUMED after successful payment
  const reservations = [...db.getReservations()];
  assert.ok(
    reservations.every((r: any) => r.status === "CONSUMED"),
    `Expected all reservations CONSUMED, got: ${JSON.stringify(reservations)}`
  );
});

test("failed payment keeps reservations ACTIVE (retry eligible)", async () => {
  // Force MOCK_CARD to fail by setting env var
  process.env.MOCK_CARD_FORCE_FAIL = "true";
  try {
    const db = setupCheckoutDb([
      { id: 1, price: 10, stock: 100 },
    ]);
    const { checkout } = await import("../app/lib/checkout.ts");

    const result = await checkout(
      1,
      [{ productId: 1, quantity: 2 }],
      {
        name: "Ada",
        phone: "03001234567",
        address: "123 Street",
        city: "Lahore",
        postalCode: "54000",
      },
      { paymentMethod: "MOCK_CARD", idempotencyKey: "key-fail" },
      { db }
    );

    assert.strictEqual(result.paymentStatus, "FAILED");
    // Reservations should remain ACTIVE (not CONSUMED, not RELEASED)
    const reservations = [...db.getReservations()];
    assert.ok(
      reservations.every((r: any) => r.status === "ACTIVE"),
      `Expected all reservations ACTIVE, got: ${JSON.stringify(reservations)}`
    );
  } finally {
    delete process.env.MOCK_CARD_FORCE_FAIL;
  }
});

test("late provider response cannot overwrite terminal payment state", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  // First checkout with MOCK_CARD succeeds
  const first = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "MOCK_CARD", idempotencyKey: "key-terminal" },
    { db }
  );
  assert.strictEqual(first.paymentStatus, "PAID");

  // A "late" duplicate checkout with same key should replay the existing PAID order,
  // not mark it as failed
  const second = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    {
      name: "Ada",
      phone: "03001234567",
      address: "123 Street",
      city: "Lahore",
      postalCode: "54000",
    },
    { paymentMethod: "MOCK_CARD", idempotencyKey: "key-terminal" },
    { db }
  );
  assert.strictEqual(second.idempotentDuplicate, true);
  assert.strictEqual(second.paymentStatus, "PAID");
  // Payment should still be PAID, not overwritten to FAILED
  assert.strictEqual(db.calls.paymentCreate, 1);
});

// ===== Concurrent duplicate checkout tests =====

test("concurrent duplicate checkout requests do not create duplicate orders", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 10 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  // Simulate concurrent requests: both start at the same time.
  // The first one creates the order; the second hits P2002 and replays.
  const results = await Promise.all([
    checkout(
      1,
      [{ productId: 1, quantity: 1 }],
      {
        name: "Ada",
        phone: "03001234567",
        address: "123 Street",
        city: "Lahore",
        postalCode: "54000",
      },
      { paymentMethod: "COD", idempotencyKey: "key-race" },
      { db }
    ),
    checkout(
      1,
      [{ productId: 1, quantity: 1 }],
      {
        name: "Ada",
        phone: "03001234567",
        address: "123 Street",
        city: "Lahore",
        postalCode: "54000",
      },
      { paymentMethod: "COD", idempotencyKey: "key-race" },
      { db }
    ),
  ]);

  // Exactly one should be the original, one should be the idempotent duplicate
  const duplicates = results.filter((r) => r.idempotentDuplicate === true);
  const originals = results.filter((r) => r.idempotentDuplicate === false);
  assert.strictEqual(originals.length, 1);
  assert.strictEqual(duplicates.length, 1);
  // Only one payment created
  assert.strictEqual(db.calls.paymentCreate, 1);
});

// ===== Stock reservation lifecycle tests =====

test("expired ACTIVE reservation does not decrement stock twice on retry", () => {
  const now = new Date();
  // ACTIVE means stock already deducted; expired ACTIVE should only extend
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 5,
        status: "ACTIVE",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "extend", "Expired ACTIVE should extend, not deduct again");
});

test("RELEASED reservation correctly re-reserves stock", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 5,
        status: "RELEASED",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "deduct-and-reactivate");
});

test("CONSUMED reservation is not deducted again", () => {
  const now = new Date();
  const actions = computeReservationActions(
    [
      {
        id: 1,
        orderId: 1,
        productId: 1,
        quantity: 5,
        status: "CONSUMED",
        expiresAt: new Date(now.getTime() - 1000),
        createdAt: now,
        updatedAt: now,
      },
    ],
    now
  );
  assert.strictEqual(actions[0].kind, "skip");
});

// ===== Idempotency key lifecycle tests =====

test("fresh idempotency key for identical purchase after success", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  // First checkout succeeds
  const first = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    { name: "Ada", phone: "03001234567", address: "123 Street", city: "Lahore", postalCode: "54000" },
    { paymentMethod: "COD", idempotencyKey: "fresh-key-1" },
    { db }
  );
  assert.strictEqual(first.idempotentDuplicate, false);

  // Identical purchase with a different key creates a new order (no P2002)
  const second = await checkout(
    1,
    [{ productId: 1, quantity: 1 }],
    { name: "Ada", phone: "03001234567", address: "123 Street", city: "Lahore", postalCode: "54000" },
    { paymentMethod: "COD", idempotencyKey: "fresh-key-2" },
    { db }
  );
  assert.strictEqual(second.idempotentDuplicate, false);
  // Two distinct payments created for two distinct keys
  assert.strictEqual(db.calls.paymentCreate, 2);
});

test("existing PENDING attempt is safely recovered on same-key checkout", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{
      id: 1000,
      userId: 1,
      shippingName: "Ada",
      shippingPhone: "03001234567",
      shippingAddress: "123 Street",
      shippingCity: "Lahore",
      shippingPostalCode: "54000",
      items: [{ productId: 1, quantity: 1, price: 10 }],
    }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PENDING",
      amount: 10,
      checkoutKey: "recover-key-1",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "recover-key-1",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { checkout } = await import("../app/lib/checkout.ts");

  process.env.MOCK_CARD_FORCE_FAIL = "false";
  try {
    const result = await checkout(
      1,
      [{ productId: 1, quantity: 1 }],
      { name: "Ada", phone: "03001234567", address: "123 Street", city: "Lahore", postalCode: "54000" },
      { paymentMethod: "MOCK_CARD", idempotencyKey: "recover-key-1" },
      { db }
    );

    // Should recover as idempotent duplicate, not create new records
    assert.strictEqual(result.idempotentDuplicate, true);
    assert.strictEqual(db.calls.paymentCreate, 0); // No new payment
    assert.strictEqual(db.calls.attemptCreate, 0); // No new attempt

    // Payment should have been resolved (no longer PENDING)
    const payments = db.getPayments();
    const payment = payments.find((p: any) => p.id === 2000)!;
    assert.ok(payment, "Payment should exist");
    assert.notStrictEqual(payment.status, "PENDING", "Payment should be resolved, not PENDING");
  } finally {
    delete process.env.MOCK_CARD_FORCE_FAIL;
  }
});

test("P2002 concurrent duplicate recovers PENDING attempt without duplicates", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{
      id: 1000,
      userId: 1,
      shippingName: "Ada",
      shippingPhone: "03001234567",
      shippingAddress: "123 Street",
      shippingCity: "Lahore",
      shippingPostalCode: "54000",
      items: [{ productId: 1, quantity: 1, price: 10 }],
    }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PENDING",
      amount: 10,
      checkoutKey: "p2002-recover-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "p2002-recover-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { checkout } = await import("../app/lib/checkout.ts");

  process.env.MOCK_CARD_FORCE_FAIL = "true";
  try {
    // This checkout hits P2002 (payment with same key already exists)
    // and should recover the PENDING attempt instead of duplicating.
    const result = await checkout(
      1,
      [{ productId: 1, quantity: 1 }],
      { name: "Ada", phone: "03001234567", address: "123 Street", city: "Lahore", postalCode: "54000" },
      { paymentMethod: "MOCK_CARD", idempotencyKey: "p2002-recover-key" },
      { db }
    );

    assert.strictEqual(result.idempotentDuplicate, true);
    assert.strictEqual(db.calls.paymentCreate, 0); // P2002 prevented new payment
    assert.strictEqual(db.calls.attemptCreate, 0); // No new attempt

    // Payment should be resolved as FAILED (forced provider failure)
    const payments = db.getPayments();
    const payment = payments.find((p: any) => p.id === 2000)!;
    assert.ok(payment, "Payment should exist");
    assert.strictEqual(payment.status, "FAILED", "Payment should be FAILED after forced provider failure");

    // No duplicate orders, payments, or attempts
    assert.strictEqual(db.getOrders().length, 1, "Only one order should exist");
    assert.strictEqual(db.getPayments().length, 1, "Only one payment should exist");
    assert.strictEqual(db.getAttempts().length, 1, "Only one attempt should exist");
  } finally {
    delete process.env.MOCK_CARD_FORCE_FAIL;
  }
});

test("concurrent resolvers of the same PENDING attempt resolve exactly once", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PENDING",
      amount: 10,
      checkoutKey: "concurrent-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "concurrent-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  // Fire many concurrent resolvers for the same attempt (simulating duplicate
  // retry requests). Only one should transition PENDING -> SUCCEEDED.
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      resolvePaymentAttempt(db, 3000, 2000, 1000, "concurrent-key", 10)
    )
  );

  const attempts = db.getAttempts();
  const payment = db.getPayments().find((p: any) => p.id === 2000)!;
  const reservations = db.getReservations();

  assert.strictEqual(attempts.length, 1, "No new attempts should be created");
  assert.strictEqual(attempts[0].status, "SUCCEEDED", "Attempt should be SUCCEEDED");
  assert.strictEqual(payment!.status, "PAID", "Payment should be PAID");
  assert.strictEqual(reservations.length, 1);
  assert.strictEqual(reservations[0].status, "CONSUMED", "Reservation should be CONSUMED");

  // Every concurrent caller observes the final persisted state consistently.
  for (const r of results) {
    assert.ok(r.attempt, "Resolved attempt should exist");
    assert.strictEqual(r.attempt!.status, "SUCCEEDED");
    assert.strictEqual(r.paymentStatus, "PAID");
  }
});

test("late resolver after success cannot overwrite SUCCEEDED with FAILED", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PAID",
      amount: 10,
      checkoutKey: "late-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "SUCCEEDED",
      idempotencyKey: "late-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "CONSUMED",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  // Re-resolve an already-SUCCEEDED attempt: must be a no-op.
  const result = await resolvePaymentAttempt(db, 3000, 2000, 1000, "late-key", 10);

  assert.strictEqual(result.attempt!.status, "SUCCEEDED", "Attempt must remain SUCCEEDED");
  assert.strictEqual(result.paymentStatus, "PAID", "Payment must remain PAID");
  assert.strictEqual(db.getAttempts().length, 1, "No new attempts");
  assert.strictEqual(db.getReservations()[0].status, "CONSUMED", "Reservation stays CONSUMED");
});

// ===== Unknown / timeout outcomes (B6, B7) =====

test("B6 provider timeout/unknown is NOT recorded as failure and leaves reservations intact", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PENDING",
      amount: 10,
      checkoutKey: "unknown-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "unknown-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  process.env.MOCK_CARD_FORCE_OUTCOME = "timeout";
  try {
    const r = await resolvePaymentAttempt(db, 3000, 2000, 1000, "unknown-key", 10);

    assert.strictEqual(r.outcome, "unknown", "Outcome should be unknown");
    assert.strictEqual(r.requiresReconciliation, true, "Should require reconciliation");

    // CRITICAL: a timeout must NOT be recorded as a failure.
    assert.strictEqual(db.getPayments().find((p: any) => p.id === 2000)!.status, "PENDING", "Payment must stay PENDING, not FAILED");
    assert.strictEqual(db.getAttempts().find((a: any) => a.id === 3000)!.status, "PENDING", "Attempt must stay PENDING, not FAILED");
    // Reservations untouched (not consumed, not released/restored).
    assert.strictEqual(db.getReservations()[0].status, "ACTIVE", "Reservation must stay ACTIVE (untouched)");
    assert.strictEqual(db.getProducts().find((p: any) => p.id === 1)!.stock, 10, "Stock must not change on unknown");
  } finally {
    delete process.env.MOCK_CARD_FORCE_OUTCOME;
  }
});

test("B7 unknown outcome recovers on later success with the same idempotency key", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PENDING",
      amount: 10,
      checkoutKey: "recover-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "recover-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  // First attempt: provider times out -> unknown, stays PENDING.
  process.env.MOCK_CARD_FORCE_OUTCOME = "timeout";
  try {
    const r = await resolvePaymentAttempt(db, 3000, 2000, 1000, "recover-key", 10);
    assert.strictEqual(r.outcome, "unknown");
    assert.strictEqual(db.getPayments().find((p: any) => p.id === 2000)!.status, "PENDING");
  } finally {
    delete process.env.MOCK_CARD_FORCE_OUTCOME;
  }

  // Later recovery (same key) succeeds -> PAID / SUCCEEDED / CONSUMED.
  process.env.MOCK_CARD_FORCE_OUTCOME = "success";
  try {
    const r2 = await resolvePaymentAttempt(db, 3000, 2000, 1000, "recover-key", 10);
    assert.strictEqual(r2.outcome, "success");
    assert.strictEqual(db.getPayments().find((p: any) => p.id === 2000)!.status, "PAID");
    assert.strictEqual(db.getAttempts().find((a: any) => a.id === 3000)!.status, "SUCCEEDED");
    assert.strictEqual(db.getReservations()[0].status, "CONSUMED");
    // Idempotency key preserved on the attempt.
    assert.strictEqual(db.getAttempts().find((a: any) => a.id === 3000)!.idempotencyKey, "recover-key");
  } finally {
    delete process.env.MOCK_CARD_FORCE_OUTCOME;
  }
});

// ===== Stale protection: late failure must not downgrade PAID (B5) =====

test("B5 late definitive failure cannot downgrade a PAID payment", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 9 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PAID",
      amount: 10,
      checkoutKey: "latefail-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "SUCCEEDED",
      idempotencyKey: "latefail-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "CONSUMED",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  process.env.MOCK_CARD_FORCE_OUTCOME = "failure";
  try {
    // A late/declined result for an already-paid order must not downgrade it.
    const r = await resolvePaymentAttempt(db, 3000, 2000, 1000, "latefail-key", 10);
    assert.strictEqual(db.getPayments().find((p: any) => p.id === 2000)!.status, "PAID", "Payment must stay PAID (never PAID->FAILED)");
    assert.strictEqual(db.getAttempts().find((a: any) => a.id === 3000)!.status, "SUCCEEDED", "Attempt must stay SUCCEEDED");
    assert.strictEqual(db.getReservations()[0].status, "CONSUMED", "Reservation must stay CONSUMED (not released/restored)");
  } finally {
    delete process.env.MOCK_CARD_FORCE_OUTCOME;
  }
});

test("B5 late failure cannot downgrade PAID payment with a stray PENDING attempt", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 9 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "PAID",
      amount: 10,
      checkoutKey: "stray-key",
    }],
    attempts: [{
      id: 3000,
      paymentId: 2000,
      attemptNumber: 1,
      status: "PENDING",
      idempotencyKey: "stray-key",
      provider: "MOCK_CARD",
    }],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { resolvePaymentAttempt } = await import("../app/lib/payment/orchestration.ts");

  process.env.MOCK_CARD_FORCE_OUTCOME = "failure";
  try {
    const r = await resolvePaymentAttempt(db, 3000, 2000, 1000, "stray-key", 10);
    // Payment is terminal PAID; must not be flipped to FAILED by a late failure.
    assert.strictEqual(db.getPayments().find((p: any) => p.id === 2000)!.status, "PAID", "Payment must stay PAID");
    // Not downgraded; the pre-check/Tx guard skips the transition.
    assert.notStrictEqual(db.getAttempts().find((a: any) => a.id === 3000)!.status, "FAILED");
  } finally {
    delete process.env.MOCK_CARD_FORCE_OUTCOME;
  }
});

// ===== Retry creation: single reactivation, one active attempt (A1, D11) =====

test("A1 expired ACTIVE reservation is extended without double decrement on retry", async () => {
  const db = makeMockDb({
    // stock already reflects the original deduction (10 - 1 = 9)
    products: [{ id: 1, price: 10, stock: 9 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "FAILED",
      amount: 10,
      checkoutKey: "re-act-key",
    }],
    attempts: [], // no PENDING attempt; eligible for a fresh retry attempt
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() - 1000), // expired
    }],
  });
  const { createRetryAttempt } = await import("../app/lib/payment/retry.ts");

  const attempt = await createRetryAttempt(db, {
    orderId: 1000,
    paymentId: 2000,
    idempotencyKey: "retry-key-1",
  });

  assert.ok(attempt, "Retry attempt should be created");
  assert.strictEqual(attempt.status, "PENDING");

  // Expired ACTIVE must be EXTENDED, not re-deducted: stock stays 9 (not 8).
  assert.strictEqual(db.getProducts().find((p: any) => p.id === 1)!.stock, 9, "Stock must NOT be double-decremented for expired ACTIVE");
  const res = db.getReservations()[0];
  assert.strictEqual(res.status, "ACTIVE", "Expired ACTIVE should be reactivated/extended");
  assert.ok(res.expiresAt.getTime() > Date.now(), "Expiry should be extended into the future");
});

test("A1 RELEASED reservation is re-deducted exactly once on reactivation", async () => {
  const db = makeMockDb({
    // stock was restored on release, so it is back to 10
    products: [{ id: 1, price: 10, stock: 10 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "FAILED",
      amount: 10,
      checkoutKey: "released-key",
    }],
    attempts: [],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "RELEASED",
      expiresAt: new Date(Date.now() - 1000),
    }],
  });
  const { createRetryAttempt } = await import("../app/lib/payment/retry.ts");

  await createRetryAttempt(db, {
    orderId: 1000,
    paymentId: 2000,
    idempotencyKey: "retry-key-2",
  });

  // RELEASED stock was restored (10); re-deducting once yields 9 (not 8, not 10).
  assert.strictEqual(db.getProducts().find((p: any) => p.id === 1)!.stock, 9, "RELEASED reservation must be re-deducted exactly once");
  assert.strictEqual(db.getReservations()[0].status, "ACTIVE", "RELEASED reservation should be reactivated");
});

test("D11 a second retry cannot create a conflicting attempt while one is PENDING", async () => {
  const db = makeMockDb({
    products: [{ id: 1, price: 10, stock: 9 }],
    orders: [{ id: 1000, userId: 1 }],
    payments: [{
      id: 2000,
      orderId: 1000,
      method: "MOCK_CARD",
      status: "FAILED",
      amount: 10,
      checkoutKey: "one-attempt-key",
    }],
    attempts: [],
    reservations: [{
      id: 4000,
      orderId: 1000,
      productId: 1,
      quantity: 1,
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 1000 * 60 * 30),
    }],
  });
  const { createRetryAttempt } = await import("../app/lib/payment/retry.ts");

  const first = await createRetryAttempt(db, {
    orderId: 1000,
    paymentId: 2000,
    idempotencyKey: "attempt-key-A",
  });
  assert.ok(first);

  // A concurrent/sequential second retry must NOT create a second attempt.
  await assert.rejects(
    () => createRetryAttempt(db, { orderId: 1000, paymentId: 2000, idempotencyKey: "attempt-key-B" }),
    /already in progress/i,
    "Second retry should be rejected while a PENDING attempt exists"
  );

  assert.strictEqual(db.getAttempts().length, 1, "Exactly one active attempt");
});
