"use client";

import {
  createContext,
  useContext,
  useSyncExternalStore,
} from "react";
import type { Product } from "@/components/productcard";

const CartContext = createContext<CartContextType | null>(null);

type CartItem = Product & {
  quantity: number;
};
type CartContextType = {
  cart: CartItem[];
  addToCart: (product: Product) => void
  removeFromCart:(id:number)=>void
  increaseQuantity: (id: number) => void
  decreaseQuantity: (id: number) => void
  clearCart:()=>void;
}

const emptyCart: CartItem[] = [];
let cartSnapshot: CartItem[] | null = null;
const listeners = new Set<() => void>();

function isCartItem(value: unknown): value is CartItem {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "number" &&
    Number.isSafeInteger(value.id) &&
    value.id > 0 &&
    "title" in value &&
    typeof value.title === "string" &&
    "price" in value &&
    typeof value.price === "number" &&
    Number.isFinite(value.price) &&
    "image" in value &&
    typeof value.image === "string" &&
    "quantity" in value &&
    typeof value.quantity === "number" &&
    Number.isSafeInteger(value.quantity) &&
    value.quantity > 0
  );
}

function getCartSnapshot(): CartItem[] {
  if (cartSnapshot) return cartSnapshot;
  if (typeof window === "undefined") return emptyCart;

  try {
    const savedCart = localStorage.getItem("shopease-cart");
    const parsed: unknown = savedCart ? JSON.parse(savedCart) : [];
    cartSnapshot = Array.isArray(parsed)
      ? parsed.filter(isCartItem)
      : emptyCart;
  } catch {
    cartSnapshot = emptyCart;
  }
  return cartSnapshot;
}

function getServerCartSnapshot() {
  return emptyCart;
}

function subscribeToCart(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function updateCart(update: (previous: CartItem[]) => CartItem[]) {
  cartSnapshot = update(getCartSnapshot());
  try {
    localStorage.setItem("shopease-cart", JSON.stringify(cartSnapshot));
  } catch {
    // Cart remains usable in memory if browser storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function CartProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const cart = useSyncExternalStore(
    subscribeToCart,
    getCartSnapshot,
    getServerCartSnapshot
  );

  function addToCart(product: Product) {
    updateCart((previous) => {
      const exists = previous.some((item) => item.id === product.id);
      return exists
        ? previous.map((item) =>
            item.id === product.id
              ? { ...item, quantity: item.quantity + 1 }
              : item
          )
        : [...previous, { ...product, quantity: 1 }];
    });
  }

  function removeFromCart(id: number) {
    updateCart((previous) => previous.filter((item) => item.id !== id));
  }

  function increaseQuantity(id: number) {
    updateCart((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, quantity: item.quantity + 1 } : item
      )
    );
  }

  function decreaseQuantity(id: number) {
    updateCart((previous) =>
      previous.flatMap((item) => {
        if (item.id !== id) return [item];
        return item.quantity <= 1
          ? []
          : [{ ...item, quantity: item.quantity - 1 }];
      })
    );
  }

  function clearCart() {
    updateCart(() => emptyCart);
  }

  return (
    <CartContext.Provider
      value={{ cart, addToCart, removeFromCart, increaseQuantity, decreaseQuantity ,clearCart }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context){
    throw new Error ("useCart must be inside a CartProvider")
  }
  return context;
}
