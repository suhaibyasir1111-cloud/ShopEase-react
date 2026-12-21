"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Props = {
  orderId: number;
};

export default function RetryPaymentButton({ orderId }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  // One retry intent uses one stable idempotency key. Regenerated only when a
  // genuinely new retry begins after a previous one resolves.
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    crypto.randomUUID()
  );

  const handleRetry = async () => {
    setLoading(true);
    setStatus("idle");
    setMessage("");

    try {
      const response = await fetch(`/api/orders/${orderId}/payment/retry`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          idempotencyKey,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        setStatus("error");
        setMessage(result.error || "Retry failed");
        setIdempotencyKey(crypto.randomUUID());
        return;
      }

      setStatus("success");
      setMessage(result.message || "Payment result updated");
      setIdempotencyKey(crypto.randomUUID());
      await router.refresh();
    } catch (error) {
      setStatus("error");
      setMessage("Something went wrong. Please try again.");
      setIdempotencyKey(crypto.randomUUID());
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-4">
      <button
        onClick={handleRetry}
        disabled={loading}
        className="mt-5 bg-red-600 text-white px-6 py-3 rounded-lg hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {loading ? "Retrying..." : "Retry Payment"}
      </button>

      {status === "success" && (
        <p className="mt-3 text-green-600 text-sm font-medium">{message}</p>
      )}

      {status === "error" && message && (
        <p className="mt-3 text-red-600 text-sm">{message}</p>
      )}
    </div>
  );
}
