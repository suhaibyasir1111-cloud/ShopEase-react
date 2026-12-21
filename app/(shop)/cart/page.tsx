
"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { shippingSchema } from "@/app/lib/schemas/checkout";
import type { z } from "zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/contexts/cartcontext";
import { ShoppingBag, ArrowRight } from "lucide-react";
import {
  sha256Digest,
  canonicalIntentFingerprint,
} from "./intent.ts";
import { shouldAdvanceCheckout } from "@/app/lib/checkout-response";

export default function CartPage() {
  const {
    cart,
    removeFromCart,
    increaseQuantity,
    decreaseQuantity,
    clearCart,
  } = useCart();
  type ShippingFormValues = z.infer<typeof shippingSchema>;

const {
  register,
  handleSubmit,
  formState: { errors },
  watch,
} = useForm<ShippingFormValues>({
  resolver: zodResolver(shippingSchema),
  defaultValues: {
    name: "",
    phone: "",
    address: "",
    city: "",
    postalCode: "",
  },
});

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [failedOrderId, setFailedOrderId] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "MOCK_CARD">("COD");
  // A checkout-session nonce persists across page refreshes for the same
  // purchase intent (stored in sessionStorage, never raw PII) and is cleared
  // only after a successful checkout. Combining the nonce with the payload
  // fingerprint yields a key that: (a) survives refresh for the same intent,
  // (b) changes for a new purchase even with identical cart/shipping, and
  // (c) never leaks raw shipping details to browser storage.
  const [checkoutNonce, setCheckoutNonce] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const intentRef = useRef<{
    cart: { productId: number; quantity: number }[];
    paymentMethod: string;
    shipping: ShippingFormValues;
  } | null>(null);
  const router = useRouter();

  const shipping = watch();

  // Initialize the checkout-session nonce from sessionStorage or generate one.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem("shopEase:checkoutNonce");
    } catch {
      // sessionStorage may be unavailable in some environments.
    }
    if (!stored) {
      stored = crypto.randomUUID();
      try {
        sessionStorage.setItem("shopEase:checkoutNonce", stored);
      } catch {
        // Ignore storage failures; fall back to in-memory only.
      }
    }
    setCheckoutNonce(stored);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Cannot compute a key without a nonce or a non-empty cart.
      if (!checkoutNonce || cart.length === 0) {
        if (!cancelled) {
          setIdempotencyKey(null);
          intentRef.current = null;
        }
        return;
      }

      const intent = {
        cart: [...cart].sort((a, b) => a.id - b.id).map((item) => ({
          productId: item.id,
          quantity: item.quantity,
        })),
        paymentMethod,
        shipping,
      };

      const previous = intentRef.current;
      const unchanged =
        previous !== null &&
        previous.paymentMethod === intent.paymentMethod &&
        previous.cart.length === intent.cart.length &&
        previous.cart.every(
          (c, i) =>
            c.productId === intent.cart[i].productId &&
            c.quantity === intent.cart[i].quantity
        ) &&
        previous.shipping.name === intent.shipping.name &&
        previous.shipping.phone === intent.shipping.phone &&
        previous.shipping.address === intent.shipping.address &&
        previous.shipping.city === intent.shipping.city &&
        previous.shipping.postalCode === intent.shipping.postalCode;

      if (unchanged) {
        return;
      }

      intentRef.current = intent;
      const fingerprint = canonicalIntentFingerprint(
        cart.map((item) => ({ productId: item.id, quantity: item.quantity })),
        paymentMethod,
        shipping
      );
      const digest = await sha256Digest(`${checkoutNonce}:${fingerprint}`);
      if (!cancelled) {
        setIdempotencyKey(digest);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checkoutNonce, cart, paymentMethod, shipping]);

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );
  const handleCheckout = async (shipping:ShippingFormValues) => {
    if (cart.length === 0)
       return;
    // Never submit with an incomplete or missing idempotency key.
    if (!idempotencyKey) {
      setMessage("Checkout key not ready. Please wait and try again.");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          items: cart.map((item) => ({
            productId: item.id,
            quantity: item.quantity,
          })),
          shipping,
          paymentMethod,
          idempotencyKey,
        }),
      });
      const result = await response.json();
      if (response.status === 401) {
        router.push("/login?returnTo=%2Fcart");
        return;
      }
      if (shouldAdvanceCheckout(response.status, result.paymentStatus)) {
        // Successful checkout (PAID, or preserved PENDING/UNKNOWN/COD): clear
        // the completed intent so a future purchase with identical details
        // receives a fresh idempotency key.
        try {
          sessionStorage.removeItem("shopEase:checkoutNonce");
        } catch {
          // Ignore storage failures.
        }
        setCheckoutNonce(null);
        setIdempotencyKey(null);
        intentRef.current = null;
        setFailedOrderId(null);
        clearCart();
        router.push(`/order-sucess/${result.order.id}`);
        return;
      }
      // Definitive payment failure: keep the cart/nonce and surface the order
      // so the client can retry/recover. Never navigate as if payment succeeded.
      if (result.paymentStatus === "FAILED" && result.order) {
        setFailedOrderId(result.order.id);
        setMessage(
          `Payment failed for order #${result.order.id}. ${
            result.message || "The order was saved so you can retry payment."
          }`
        );
        return;
      }
      setMessage(result.error || "Checkout failed");
    } catch (error) {
      console.error(error);
      setMessage("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const retryPayment = async (orderId: number) => {
    setRetrying(true);
    setMessage("");
    try {
      const response = await fetch(`/api/orders/${orderId}/payment/retry`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      const data = await response.json();
      if (response.ok && data.paymentStatus === "PAID") {
        try {
          sessionStorage.removeItem("shopEase:checkoutNonce");
        } catch {
          // Ignore storage failures.
        }
        setCheckoutNonce(null);
        setIdempotencyKey(null);
        intentRef.current = null;
        setFailedOrderId(null);
        clearCart();
        router.push(`/order-sucess/${orderId}`);
        return;
      }
      if (response.ok) {
        setMessage(
          data.message ||
            "Payment is still processing or was declined. You can try again."
        );
      } else {
        setMessage(data.error || "Retry failed");
      }
    } catch (error) {
      console.error(error);
      setMessage("Something went wrong. Please try again.");
    } finally {
      setRetrying(false);
    }
  };

   return (
    <main className="w-full min-w-0 max-w-6xl mx-auto bg-gray-100 p-4 min-h-screen sm:p-6 md:p-8">
      <h1 className="text-3xl font-bold mb-8 sm:text-4xl">
        Shopping Cart
      </h1>

      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center bg-white rounded-lg p-6 text-center sm:p-8">
              <div className="mx-auto w-20 h-20 rounded-full bg-blue-50 flex items-center justify-center mb-6">
                 <ShoppingBag size={38} className="text-blue-600" />
             </div>

              <h2 className="text-xl font-semibold">
                Your cart is empty
              </h2>
              <p className="text-gray-500 mt-3">
               Looks like you haven&apos;t added anything to your cart yet.
               Explore our products and find something you love.
              </p>
              <Link
                href="/productss"
                className="inline-flex items-center gap-2 mt-5 bg-blue-600 text-white px-6 py-3 rounded-lg"
              >
                Continue Shopping
                <ArrowRight size={18}/>
              </Link>


        </div>
        ) : (
        <>
          {cart.map((item) => (
            <div
              key={item.id}
              className="border rounded-lg p-4 mb-4 flex flex-col gap-6 bg-white sm:flex-row sm:items-center"
            >
              <img
                src={item.image}
                alt={item.title}
                className="w-24 h-24 shrink-0 object-contain"
              />

              <div className="min-w-0 flex-1">
                <h2 className="font-bold break-words">
                  {item.title}
                </h2>

                <p>Rs. {item.price.toLocaleString()}</p>

                <button
                  onClick={() => removeFromCart(item.id)}
                  className="mt-3 bg-red-600 text-white px-4 py-2 rounded hover:bg-red-700"
                >
                  Remove
                </button>

                <div className="flex items-center gap-3 mt-3">
                  <button
                    onClick={() => decreaseQuantity(item.id)}
                    aria-label={`Decrease quantity of ${item.title}`}
                    className="h-10 w-10 rounded border"
                  >
                    -
                  </button>

                  <span>{item.quantity}</span>

                  <button
                    onClick={() => increaseQuantity(item.id)}
                    aria-label={`Increase quantity of ${item.title}`}
                    className="h-10 w-10 rounded border"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          ))}
     <form
  onSubmit={handleSubmit(handleCheckout)}
  className="w-full min-w-0 bg-white rounded-lg p-4 mt-6 space-y-4 sm:p-6"
>
  <h2 className="text-2xl font-bold">
    Shipping Information
  </h2>

  {/* Customer Name */}
  <div>
    <label className="block mb-2 font-medium">
      Customer Name
    </label>

    <input
      {...register("name")}
      placeholder="Enter your name"
      className="w-full border rounded-lg p-3"
    />

    {errors.name && (
      <p className="text-red-600 text-sm mt-1">
        {errors.name.message}
      </p>
    )}
  </div>

  {/* Phone */}
  <div>
    <label className="block mb-2 font-medium">
      Phone Number
    </label>

    <input
      {...register("phone")}
      type="tel"
      placeholder="03001234567"
      className="w-full border rounded-lg p-3"
    />

    {errors.phone && (
      <p className="text-red-600 text-sm mt-1">
        {errors.phone.message}
      </p>
    )}
  </div>

  {/* Address */}
  <div>
    <label className="block mb-2 font-medium">
      Address
    </label>

    <input
      {...register("address")}
      placeholder="Enter delivery address"
      className="w-full border rounded-lg p-3"
    />

    {errors.address && (
      <p className="text-red-600 text-sm mt-1">
        {errors.address.message}
      </p>
    )}
  </div>

  {/* City */}
  <div>
    <label className="block mb-2 font-medium">
      City
    </label>

    <input
      {...register("city")}
      placeholder="Enter city"
      className="w-full border rounded-lg p-3"
    />

    {errors.city && (
      <p className="text-red-600 text-sm mt-1">
        {errors.city.message}
      </p>
    )}
  </div>

  {/* Postal Code */}
  <div>
    <label className="block mb-2 font-medium">
      Postal Code
    </label>

    <input
      {...register("postalCode")}
      placeholder="54000"
      className="w-full border rounded-lg p-3"
    />

  {errors.postalCode && (
    <p className="text-red-600 text-sm mt-1">
      {errors.postalCode.message}
    </p>
  )}
</div>

  {/* Payment Method */}
  <div>
    <label className="block mb-2 font-medium">
      Payment Method
    </label>

    <div className="flex items-center gap-2">
      <input
        id="payment-cod"
        type="radio"
        name="paymentMethod"
        value="COD"
        checked={paymentMethod === "COD"}
        onChange={() => setPaymentMethod("COD")}
        className="rounded border-gray-300"
      />
      <label htmlFor="payment-cod" className="cursor-pointer">
        Cash on Delivery (pay on delivery)
      </label>
    </div>

    <div className="flex items-center gap-2 mt-2">
      <input
        id="payment-mock-card"
        type="radio"
        name="paymentMethod"
        value="MOCK_CARD"
        checked={paymentMethod === "MOCK_CARD"}
        onChange={() => setPaymentMethod("MOCK_CARD")}
        className="rounded border-gray-300"
      />
      <label htmlFor="payment-mock-card" className="cursor-pointer">
        Mock Card (simulated card payment)
      </label>
    </div>
  </div>

  {/* Total and Submit */}
  <div className="border-t pt-4">
    <h2 className="text-2xl font-bold">
      Total: Rs. {total.toLocaleString()}
    </h2>

    <button
      type="submit"
      disabled={loading || cart.length === 0 || !idempotencyKey}
      className="mt-5 bg-green-600 text-white px-6 py-3 rounded-lg hover:bg-green-700 disabled:opacity-50"
    >
      {!idempotencyKey ? "Preparing checkout..." : loading ? "Placing Order..." : "Place Order"}
    </button>

    {message && (
      <p className="mt-3 text-red-600">{message}</p>
    )}
  </div>
</form>
            {failedOrderId !== null && (
              <div className="mt-4 flex flex-col items-start gap-2">
                <button
                  type="button"
                  onClick={() => retryPayment(failedOrderId)}
                  disabled={retrying}
                  className="bg-red-600 text-white px-5 py-2.5 rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  {retrying ? "Retrying..." : "Retry payment"}
                </button>
                <p className="text-xs text-gray-500">
                  Your order and payment attempt were saved. Retry reuses the
                  same order.
                </p>
              </div>
            )}
            {message && (
              <p className="mt-3 text-red-600">
                {message}
              </p>
            )}
        </>
      )}
    </main>
 )
}
