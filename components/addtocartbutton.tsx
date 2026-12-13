"use client";
import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/contexts/cartcontext";
import type { Product } from "./productcard";

const AddToCartButton = ({ product }: { product: Product }) => {
  const { addToCart } = useCart();
  const [added, setAdded] = useState(false);

  function handleAddToCart() {
    addToCart(product);
    setAdded(true);
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleAddToCart}
        className="mt-4 w-full rounded bg-blue-600 py-2 text-white hover:bg-blue-700"
      >
        Add To Cart
      </button>
      {added && (
        <p role="status" className="mt-2 text-sm text-green-700">
          Added to cart.{" "}
          <Link href="/cart" className="font-semibold underline">
            View Cart
          </Link>
        </p>
      )}
    </div>
  );
}

export default AddToCartButton;
