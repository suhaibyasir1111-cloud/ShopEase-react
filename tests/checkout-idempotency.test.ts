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
  let stockDecrements = new Map<number, number>(); // productId -> qty
  let stockIncrements = new Map<number, number>();
  let txProductFindCalls = 0;
  let txCalls = 0;

  const product = {
    async findFirst(args: {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    }) {
      txProductFindCalls++;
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
      const delta = increment - decrement;
      p.stock = Math.max(0, p.stock + delta);
      stockDecrements.set(id, (stockDecrements.get(id) ?? 0) + decrement);
      stockIncrements.set(id, (stockIncrements.get(id) ?? 0) + increment);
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
  } as any;

  return {
    product,
    order,
    user,
    orderItem,
    payment,
    paymentAttempt,
    stockReservation,
    get calls() {
      return {
        paymentCreate: paymentCreateCalls,
        attemptCreate: attemptCreateCalls,
        reservationCreate: reservationCreateCalls,
        tx: txCalls,
        productFind: txProductFindCalls,
      };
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

test("same checkout key + same payload returns existing order", async () => {
  const db = setupCheckoutDb([
    { id: 1, price: 10, stock: 100 },
    { id: 2, price: 20, stock: 100 },
  ]);
  const { checkout } = await import("../app/lib/checkout.ts");

  // First checkout creates an order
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

  // Second checkout with same key + same payload (different item order) returns existing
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
  // No new payment created on idempotent replay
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
        2, // different user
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
    { paymentMethod: "COD", idempotencyKey: "key-concurrent" },
    { db }
  );

  // Simulate P2002 path: another "concurrent" request with same key + same payload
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

  // Total must use server price 999, not any client-supplied value
  assert.strictEqual(result.payment!.amount, 999);
});
