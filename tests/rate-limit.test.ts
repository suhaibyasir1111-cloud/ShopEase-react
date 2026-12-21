import { test } from "node:test";
import assert from "node:assert";
import { checkRateLimit } from "../app/lib/rate-limit.ts";

test("rate limit allows requests under the limit", () => {
  const result = checkRateLimit("user-1", { limit: 3, windowMs: 1000 });
  assert.strictEqual(result.allowed, true);
  assert.strictEqual(result.remaining, 2);
});

test("rate limit blocks requests over the limit", () => {
  const id = "user-blocked";
  checkRateLimit(id, { limit: 2, windowMs: 1000 });
  checkRateLimit(id, { limit: 2, windowMs: 1000 });
  const result = checkRateLimit(id, { limit: 2, windowMs: 1000 });
  assert.strictEqual(result.allowed, false);
  assert.strictEqual(result.remaining, 0);
  assert.strictEqual(typeof result.retryAfterSeconds, "number");
  assert.ok(result.retryAfterSeconds > 0);
});

test("rate limit treats distinct identifiers independently", () => {
  const a = checkRateLimit("id-a", { limit: 1, windowMs: 1000 });
  const b = checkRateLimit("id-b", { limit: 1, windowMs: 1000 });
  assert.strictEqual(a.allowed, true);
  assert.strictEqual(b.allowed, true);
});
