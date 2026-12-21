/**
 * SHA-256 digest of a string. Used to derive a deterministic,
 * non-reversible checkout-intent fingerprint from cart contents, payment
 * method, and shipping payload.
 */
export async function sha256Digest(input: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Normalizes shipping form values for deterministic fingerprinting.
 * Trims whitespace but does not alter or leak raw PII beyond the hash.
 */
export function normalizeShippingForIntent(
  shipping: { name: string; phone: string; address: string; city: string; postalCode: string }
) {
  return {
    name: shipping.name.trim(),
    phone: shipping.phone.trim(),
    address: shipping.address.trim(),
    city: shipping.city.trim(),
    postalCode: shipping.postalCode.trim(),
  };
}

/**
 * Canonical fingerprint of a checkout intent, sorted so ordering cannot cause
 * a false mismatch. Includes cart, payment method, and normalized shipping
 * details. The output is hashed before use as an idempotency key, so raw
 * shipping PII is never stored or transmitted in browser storage.
 */

export function canonicalIntentFingerprint(
  cartItems: { productId: number; quantity: number }[],
  paymentMethod: string,
  shipping: {
    name: string;
    phone: string;
    address: string;
    city: string;
    postalCode: string;
  }
): string {
  return JSON.stringify({
    items: [...cartItems]
      .sort((a, b) => a.productId - b.productId)
      .map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
    paymentMethod,
    shipping: normalizeShippingForIntent(shipping),
  });
}
