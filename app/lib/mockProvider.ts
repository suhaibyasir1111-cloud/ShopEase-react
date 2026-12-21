/**
 * Mock payment provider outcome.
 *
 * Three distinct outcomes are modeled because conflating them is unsound:
 * - success: provider confirmed the charge.
 * - failure: provider definitively declined/rejected (safe to mark FAILED).
 * - unknown: timeout / connection failure / interrupted communication. The
 *   charge state is ambiguous and MUST NOT be treated as a failure. The
 *   same idempotency key is preserved so a later reconciliation/retry can
 *   recover the true outcome.
 */
export type MockChargeResult =
  | { outcome: "success"; providerTransactionId: string }
  | { outcome: "failure"; providerTransactionId: string; failureReason: string }
  | { outcome: "unknown"; providerTransactionId: string; reason: string };

type MockChargeInput = {
  amount: number;
  idempotencyKey: string;
};

/**
 * Server-side mock payment provider (MOCK_CARD).
 *
 * Simulates provider outcomes without real card details or external network
 * calls. Never collects, logs, or stores actual payment credentials.
 *
 * Development-only controls (ignored in production) let tests force a
 * deterministic outcome:
 *   MOCK_CARD_FORCE_OUTCOME = success | failure | timeout
 *   MOCK_CARD_FORCE_FAIL   = true  (legacy alias for failure)
 *
 * The provider is stateless: a repeated idempotency key does not by itself
 * recall a prior result. Real gateways must implement idempotency by storing
 * the original result per key and returning it on retry; this mock is for
 * exercising orchestration state logic, not gateway semantics.
 */
export class MockPaymentProvider {
  private readonly networkDelayMs = 150;

  async charge(input: MockChargeInput): Promise<MockChargeResult> {
    const { amount, idempotencyKey } = input;

    // Simulate provider network latency. No external network calls and no
    // card data is ever collected, accepted, logged, or stored.
    await new Promise((resolve) => setTimeout(resolve, this.networkDelayMs));

    const nonProduction = process.env.NODE_ENV !== "production";
    const forced = nonProduction
      ? process.env.MOCK_CARD_FORCE_OUTCOME
      : undefined;
    const legacyFail =
      nonProduction && process.env.MOCK_CARD_FORCE_FAIL === "true";

    if (forced === "success") {
      return { outcome: "success", providerTransactionId: `mock_${idempotencyKey}` };
    }
    if (forced === "failure" || legacyFail) {
      return {
        outcome: "failure",
        providerTransactionId: `mock_${idempotencyKey}`,
        failureReason: "Provider simulated decline",
      };
    }
    if (forced === "timeout" || forced === "unknown") {
      return {
        outcome: "unknown",
        providerTransactionId: `mock_${idempotencyKey}`,
        reason: "Provider simulated timeout / unknown outcome",
      };
    }

    if (!amount || amount <= 0) {
      return {
        outcome: "failure",
        providerTransactionId: `mock_${idempotencyKey}`,
        failureReason: "Provider rejected invalid amount",
      };
    }

    // Deterministic simulation keyed by idempotency so the same key yields a
    // stable success/decline outcome across calls (unless force-overridden).
    let hash = 0;
    for (let i = 0; i < idempotencyKey.length; i++) {
      hash = (hash * 31 + idempotencyKey.charCodeAt(i)) | 0;
    }
    if (Math.abs(hash) % 100 < 85) {
      return { outcome: "success", providerTransactionId: `mock_${idempotencyKey}` };
    }
    return {
      outcome: "failure",
      providerTransactionId: `mock_${idempotencyKey}`,
      failureReason: "Provider simulated decline",
    };
  }
}

export const mockPaymentProvider = new MockPaymentProvider();