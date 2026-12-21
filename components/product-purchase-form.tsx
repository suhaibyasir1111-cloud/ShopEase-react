"use client";

import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/contexts/cartcontext";

type Props = {
  product: { id: number; title: string; price: number; image: string };
  maxQuantity: number;
  inStock: boolean;
};

export default function ProductPurchaseForm({
  product,
  maxQuantity,
  inStock,
}: Props) {
  const { addToCart } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState<"idle" | "adding" | "added">("idle");

  function adjust(delta: number) {
    const next = quantity + delta;
    if (next < 1 || next > maxQuantity) return;
    setQuantity(next);
  }

  function handleQuantityChange(event: React.ChangeEvent<HTMLInputElement>) {
    const value = Math.max(
      1,
      Math.min(maxQuantity, Number(event.currentTarget.value) || 1)
    );
    setQuantity(value);
  }

  function handleAdd() {
    if (!inStock || maxQuantity === 0) return;
    setStatus("adding");
    for (let i = 0; i < quantity; i++) {
      addToCart(product);
    }
    setStatus("added");
    setTimeout(() => setStatus("idle"), 1500);
  }

  return (
    <form onSubmit={(event) => event.preventDefault()} className="space-y-4">
      {inStock && maxQuantity > 0 ? (
        <>
          <div>
            <label htmlFor="product-quantity" className="block mb-2 font-medium">
              Quantity
            </label>
            <div className="flex items-center gap-3 w-full md:w-48">
              <button
                type="button"
                onClick={() => adjust(-1)}
                disabled={quantity <= 1}
                aria-label="Decrease quantity"
                className="shrink-0 h-10 w-10 rounded-lg border border-gray-300 flex items-center justify-center text-gray-700 hover:bg-gray-100 disabled:opacity-50 disabled:pointer-events-none"
              >
                −
              </button>
              <input
                id="product-quantity"
                type="number"
                value={quantity}
                min={1}
                max={maxQuantity}
                readOnly
                onChange={handleQuantityChange}
                className="flex-1 h-10 rounded-lg border border-gray-300 text-center font-semibold"
              />
              <button
                type="button"
                onClick={() => adjust(1)}
                disabled={quantity >= maxQuantity}
                aria-label="Increase quantity"
                className="shrink-0 h-10 w-10 rounded-lg border border-gray-300 flex items-center justify-center text-gray-700 hover:bg-gray-100 disabled:opacity-50 disabled:pointer-events-none"
              >
                +
              </button>
            </div>
            <p className="text-sm text-gray-500 mt-1">
              {maxQuantity} {maxQuantity === 1 ? "item" : "items"} available
            </p>
          </div>
          <button
            type="submit"
            onClick={handleAdd}
            disabled={status === "adding"}
            className="w-full md:w-auto rounded-lg bg-blue-600 px-6 py-3 text-white font-semibold hover:bg-blue-700 disabled:opacity-60 disabled:pointer-events-none transition"
          >
            {status === "adding" ? "Adding..." : "Add to Cart"}
          </button>
          {status === "added" && (
            <p className="text-sm text-green-700 font-medium">
              Added {quantity} {quantity === 1 ? "item" : "items"} to cart.
              <Link href="/cart" className="underline font-semibold">
                View Cart
              </Link>
            </p>
          )}
        </>
      ) : (
        <div className="rounded-lg bg-red-50 p-4 text-red-700 text-sm">
          Out of stock. This product is currently unavailable.
        </div>
      )}
    </form>
  );
}
