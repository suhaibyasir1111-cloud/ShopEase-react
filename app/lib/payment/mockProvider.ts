export type MockProviderOutcome = "success" | "failure";

export interface MockProviderResult {
  provider: "MOCK";
  success: boolean;
  failureReason?: string;
}

export interface MockPaymentProviderInput {
  amount: number;
  idempotencyKey: string;
  forcedOutcome?: MockProviderOutcome;
}

const MOCK_PROVIDER: "MOCK" = "MOCK";
const MOCK_SUCCESS_RATE = 0.85;
const MOCK_LATENCY_MS = 250;

/**
 * Server-side mock payment provider.
 *
 * Simulates payment outcomes without real card details, CVV, or external
 * network calls. Never collects, logs, or stores actual payment credentials.
 *
 * A dev-only outcome control (`forcedOutcome`) is honored exclusively in
 * development. It is enforced server-side and is never exposed as a
 * production payment capability.
 */
export async function mockPaymentProvider(
  input: MockPaymentProviderInput
): Promise<MockProviderResult> {
  await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));

  const forcedOutcome =
    process.env.NODE_ENV === "development" ? input.forcedOutcome : undefined;

  const success =
    forcedOutcome === "success"
      ? true
      : forcedOutcome === "failure"
        ? false
        : Math.random() < MOCK_SUCCESS_RATE;

  return success
    ? { provider: MOCK_PROVIDER, success: true }
    : {
        provider: MOCK_PROVIDER,
        success: false,
        failureReason: "Payment declined by mock provider",
      };
}
