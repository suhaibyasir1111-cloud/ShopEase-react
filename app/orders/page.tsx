"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type OrderItem = {
  id: number;
  productId: number;
  quantity: number;
  price: number;
};

type OrderPayment = {
  method: string;
  status: string;
  amount: number;
} | null;

type Order = {
  id: number;
  total: number;
  status: string;
  createdAt: string;
  items: OrderItem[];
  payment: OrderPayment;
};

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function fetchOrders() {
      try {
        const response = await fetch("/api/orders", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? "Please login to view your orders."
              : "Failed to load orders."
          );
        }

        const data: { orders: Order[] } = await response.json();

        setOrders(data.orders);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong."
        );
      } finally {
        setLoading(false);
      }
    }

    fetchOrders();
  }, []);

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p className="p-6">Loading your orders...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p className="p-6 text-red-600">{error}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="mb-6 text-2xl font-bold">My Orders</h1>

      {orders.length === 0 ? (
        <p className="text-gray-600">
          You have not placed any orders yet.
        </p>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <article key={order.id} className="rounded-lg border p-4">
              <div className="flex justify-between gap-4 mb-2">
                <h2 className="font-semibold">Order #{order.id}</h2>
                <span
                  className={`text-xs font-medium rounded-full px-2 py-1 ${
                    order.payment?.status === "PAID"
                      ? "bg-green-100 text-green-700"
                      : order.payment?.status === "FAILED"
                      ? "bg-red-100 text-red-700"
                      : order.payment?.status === "PENDING"
                      ? "bg-yellow-100 text-yellow-700"
                      : "bg-gray-100 text-gray-700"
                  }`}
                >
                  {order.payment?.status ?? "—"}
                </span>
              </div>

              <p className="mt-1">
                Total: Rs. {order.total.toLocaleString()}
              </p>

              <p className="text-sm text-gray-500">
                {new Date(order.createdAt).toLocaleString()}
              </p>

              <div className="mt-3">
                <h3 className="font-medium">Items</h3>
                {order.items.map((item) => (
                  <p key={item.id} className="text-sm">
                    Product #{item.productId} — Qty: {item.quantity} — Rs.{" "}
                    {item.price.toLocaleString()}
                  </p>
                ))}
              </div>

              {order.payment && (
                <p className="mt-2 text-sm text-gray-500">
                  Payment:{" "}
                  {order.payment.method === "COD"
                    ? "Cash on Delivery"
                    : "Mock Card"} &middot; Rs.{" "}
                  {order.payment.amount.toLocaleString()}
                </p>
              )}

              <Link
                href={`/orders/${order.id}`}
                className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:underline"
              >
                View details
              </Link>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
