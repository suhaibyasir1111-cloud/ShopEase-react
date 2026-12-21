"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Search, Filter, ChevronLeft, ChevronRight } from "lucide-react";

type OrderItemSummary = {
  id: number;
  product: { title: string } | null;
  quantity: number;
};

type Order = {
  id: number;
  total: number;
  status: string;
  createdAt: string;
  user: { email: string } | null;
  payment: { method: string; status: string } | null;
  items: OrderItemSummary[];
};

type OrdersResponse = {
  orders: Order[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

const ORDER_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"];

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [orderStatus, setOrderStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        search,
        orderStatus,
        paymentStatus,
        page: String(page),
        pageSize: String(pageSize),
      });
      const response = await fetch(`/api/admin/orders?${params}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("Failed to load orders");
      }
      const data: OrdersResponse = await response.json();
      setOrders(data.orders);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load orders.");
    } finally {
      setLoading(false);
    }
  }, [search, orderStatus, paymentStatus, page, pageSize]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      // Yield so setState calls are not synchronous within the effect body.
      await Promise.resolve();
      if (mounted) {
        void loadOrders();
      }
    };

    void init();

    return () => {
      mounted = false;
    };
  }, [search, orderStatus, paymentStatus, page, pageSize, loadOrders]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statusLabel = (status: string) => {
    const labels: Record<string, string> = {
      PENDING: "Pending",
      PROCESSING: "Processing",
      SHIPPED: "Shipped",
      DELIVERED: "Delivered",
      CANCELLED: "Cancelled",
    };
    return labels[status] || status;
  };

  const paymentLabel = (method: string | null) =>
    method === "COD" ? "Cash on Delivery" : method === "MOCK_CARD" ? "Mock Card" : "—";

  return (
    <div className="p-6 sm:p-8">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Orders Management</h1>
          <p className="text-gray-500">
            Manage customer orders and fulfillment status.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 size-5" />
            <input
              id="order-search"
              type="search"
              placeholder="Search by order ID, customer, or address..."
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setPage(1);
              }}
              className="border rounded-lg pl-9 pr-3 py-2 w-full text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
            value={orderStatus}
            onChange={(event) => {
              setOrderStatus(event.currentTarget.value);
              setPage(1);
            }}
            className="border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All order statuses</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
          <select
            value={paymentStatus}
            onChange={(event) => {
              setPaymentStatus(event.currentTarget.value);
              setPage(1);
            }}
            className="border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">All payment statuses</option>
            {PAYMENT_STATUSES.map((status) => (
              <option key={status} value={status}>{status}</option>
            ))}
          </select>
          <button
            onClick={loadOrders}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Filter size={16} /> Filter
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 text-red-700 text-sm mb-6">
          {error}
        </div>
      )}

      <div className="overflow-x-auto border border-gray-200 rounded-lg">
        <table className="w-full text-left border-collapse">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-3 text-gray-500 text-sm font-medium">Order ID</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Customer</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Products</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Total</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Order status</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Payment</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Date</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-gray-500">
                  Loading orders...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-gray-500">
                  No orders found matching your filters.
                </td>
              </tr>
            ) : (
              orders.map((order) => (
                <tr
                  key={order.id}
                  className="border-t hover:bg-gray-50"
                >
                  <td className="p-3">
                    <Link
                      href={`/admin/orders/${order.id}`}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      #{order.id}
                    </Link>
                  </td>
                  <td className="p-3 text-sm">
                    {order.user?.email ?? "—"}
                  </td>
                  <td className="p-3 text-sm">
                    {order.items.length === 0
                      ? "—"
                      : order.items
                          .map(
                            (item) =>
                              `${item.product?.title ?? "Unknown"} × ${
                                item.quantity
                              }`
                          )
                          .join(", ")}
                  </td>
                  <td className="p-3 font-medium">
                    Rs. {order.total.toLocaleString()}
                  </td>
                  <td className="p-3 text-sm">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                        order.status === "DELIVERED"
                          ? "bg-green-100 text-green-700"
                          : order.status === "CANCELLED"
                          ? "bg-red-100 text-red-700"
                          : order.status === "SHIPPED"
                          ? "bg-blue-100 text-blue-700"
                          : order.status === "PROCESSING"
                          ? "bg-yellow-100 text-yellow-700"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {statusLabel(order.status)}
                    </span>
                  </td>
                  <td className="p-3 text-sm">
                    {order.payment ? (
                      <>
                        <span className={paymentStatusClass(order.payment.status)}>
                          {paymentLabel(order.payment.method)}
                        </span>{" "}
                        <span className={`text-xs font-semibold uppercase tracking-wide px-2 py-0.5 rounded ${
                          order.payment.status === "PAID"
                            ? "bg-green-100 text-green-600"
                            : order.payment.status === "FAILED"
                            ? "bg-red-100 text-red-600"
                            : "bg-yellow-100 text-yellow-700"
                        }`}>
                          ({order.payment.status})
                        </span>
                      </>
                    ) : (
                      <span className="text-gray-500">—</span>
                    )}
                  </td>
                  <td className="p-3 text-sm text-gray-500">
                    {new Date(order.createdAt).toLocaleDateString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > 0 && (
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <p className="text-sm text-gray-500">
            Showing{" "}
            <span className="font-medium">
              {(page - 1) * pageSize + 1}
            </span>{" "}
            to{" "}
            <span className="font-medium">
              {Math.min(page * pageSize, total)}
            </span>{" "}
            of <span className="font-medium">{total}</span> orders
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1 || loading}
              className="rounded-l border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
            >
              <ChevronLeft size={16} /> Prev
            </button>
            <span className="px-3 py-2 text-sm text-gray-500">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="rounded-r border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
            >
              Next <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function paymentStatusClass(status: string | null): string {
  const base = "text-xs font-semibold uppercase tracking-wide px-2 py-0.5 rounded";
  if (status === "PAID") return `${base} bg-green-100 text-green-700`;
  if (status === "FAILED") return `${base} bg-red-100 text-red-700`;
  if (status === "PENDING") return `${base} bg-yellow-100 text-yellow-700`;
  return `${base} bg-gray-100 text-gray-500`;
}
