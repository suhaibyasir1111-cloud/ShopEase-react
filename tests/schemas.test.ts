import { test } from "node:test";
import assert from "node:assert";
import { checkoutSchema } from "../app/lib/schemas/checkout.ts";
import { loginSchema, registerSchema } from "../app/lib/schemas/login.ts";
import { createProductSchema } from "../app/lib/schemas/product.ts";

test("checkout schema accepts valid input", () => {
  const result = checkoutSchema.safeParse({
    paymentMethod: "COD",
    items: [{ productId: 1, quantity: 2 }],
    shipping: {
      name: "Ada Lovelace",
      phone: "03001234567",
      address: "123 Example Street",
      city: "Lahore",
      postalCode: "54000",
    },
  });
  assert.strictEqual(result.success, true);
});

test("checkout schema rejects duplicate products", () => {
  const result = checkoutSchema.safeParse({
    paymentMethod: "COD",
    items: [
      { productId: 1, quantity: 1 },
      { productId: 1, quantity: 1 },
    ],
    shipping: {
      name: "Ada",
      phone: "03001234567",
      address: "123 Example Street",
      city: "Lahore",
      postalCode: "54000",
    },
  });
  assert.strictEqual(result.success, false);
});

test("checkout schema rejects missing shipping fields", () => {
  const result = checkoutSchema.safeParse({
    paymentMethod: "COD",
    items: [{ productId: 1, quantity: 1 }],
    shipping: {
      name: "A",
      phone: "03001234567",
      address: "123 Example Street",
      city: "Lahore",
      postalCode: "54000",
    },
  });
  assert.strictEqual(result.success, false);
});

test("login schema accepts valid input", () => {
  const result = loginSchema.safeParse({
    email: "ada@example.com",
    password: "password123",
  });
  assert.strictEqual(result.success, true);
});

test("login schema rejects invalid email", () => {
  const result = loginSchema.safeParse({ email: "not-an-email", password: "x" });
  assert.strictEqual(result.success, false);
});

test("register schema enforces password length", () => {
  const ok = registerSchema.safeParse({
    email: "ada@example.com",
    password: "password123",
  });
  assert.strictEqual(ok.success, true);
  const short = registerSchema.safeParse({
    email: "ada@example.com",
    password: "short",
  });
  assert.strictEqual(short.success, false);
});

test("create product schema accepts valid input", () => {
  const result = createProductSchema.safeParse({
    title: "Widget",
    description: "A useful widget.",
    price: 9.99,
    category: "Accessories",
    image: "https://ik.imagekit.io/demo/widget.jpg",
    stock: 10,
  });
  assert.strictEqual(result.success, true);
});

test("create product schema rejects negative stock", () => {
  const result = createProductSchema.safeParse({
    title: "Widget",
    description: "A useful widget.",
    price: 9.99,
    category: "Accessories",
    image: "https://ik.imagekit.io/demo/widget.jpg",
    stock: -1,
  });
  assert.strictEqual(result.success, false);
});
