import { notFound, redirect } from "next/navigation";
import Link from "next/link";

import auth from "@/app/lib/auth";
import prisma from "@/app/lib/prisma";

export default async function AdminOrderDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const orderId = Number(id);

  if (!Number.isInteger(orderId) || orderId <= 0) {
    notFound();
  }

  const currentUser = await auth();
  if (!currentUser) {
    redirect("/login");
  }
  if (currentUser.role !== "ADMIN") {
    redirect("/");
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId },
    include: {
      user: { select: { id: true, email: true, role: true } },
      items: {
        include: {
          product: {
            select: { id: true, title: true, image: true, stock: true },
          },
        },
        orderBy: { id: "asc" },
      },
      payment: {
        select: {
          id: true,
          method: true,
          status: true,
          amount: true,
          checkoutKey: true,
          createdAt: true,
        },
      },
      stockReservations: {
        include: {
          product: { select: { id: true, title: true, stock: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });

  if (!order) {
    notFound();
  }

  const attempts = await prisma.paymentAttempt.findMany({
    where: { paymentId: order.payment?.id ?? -1 },
    select: {
      id: true,
      attemptNumber: true,
      status: true,
      provider: true,
      failureReason: true,
      createdAt: true,
      completedAt: true,
    },
    orderBy: { attemptNumber: "asc" },
  });

  const itemTotal = order.items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  return (
    <main className="max-w-6xl mx-auto p-6 sm:p-10 min-h-screen">
      <nav className="mb-8 flex items-center gap-2 text-sm text-gray-500">
        <Link
          href="/admin/orders"
          className="hover:underline focus-visible:underline"
        >
          Admin Orders
        </Link>
        <span aria-hidden="true">›</span>
        <span className="text-gray-900">Order #{order.id}</span>
      </nav>

      <h1 className="mb-6 text-2xl font-bold text-gray-900 sm:text-3xl">
        Order Details
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mb-8">
        <div className="lg:col-span-3">
          <div className="bg-white border rounded-xl p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Order Information
            </h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-gray-500">Order ID</dt>
              <dd className="font-medium">#{order.id}</dd>
              <dt className="text-gray-500">Customer</dt>
              <dd className="font-medium">
                {order.user?.email ?? "—"}
                {order.user ? (
                  <span className="ml-2 text-xs font-medium bg-gray-100 text-gray-700 rounded px-2 py-0.5">
                    {order.user.role}
                  </span>
                ) : null}
              </dd>
              <dt className="text-gray-500">Order date</dt>
              <dd className="font-medium">
                {new Date(order.createdAt).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </dd>
              <dt className="text-gray-500">Order status</dt>
              <dd className={adminOrderStatusClass(order.status)}>
                {order.status}
              </dd>
              <dt className="text-gray-500">Total amount</dt>
              <dd className="font-medium text-gray-900">
                Rs. {order.total.toLocaleString()}
              </dd>
            </dl>

            <div className="mt-6">
              <Link
                href="/admin/orders"
                className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:underline"
              >
                ← Back to orders
              </Link>
            </div>
          </div>
        </div>

        <div className="lg:col-span-1">
          <div className="bg-white border rounded-xl p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Payment
            </h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-gray-500">Method</dt>
              <dd className="font-medium">
                {order.payment?.method === "COD"
                  ? "Cash on Delivery"
                  : order.payment?.method === "MOCK_CARD"
                  ? "Mock Card"
                  : order.payment?.method ?? "—"}
              </dd>
              <dt className="text-gray-500">Status</dt>
              <dd className={adminPaymentStatusClass(order.payment?.status ?? null)}>
                {order.payment?.status ?? "—"}
              </dd>
              <dt className="text-gray-500">Amount</dt>
              <dd className="font-medium text-gray-900">
                Rs. {order.payment?.amount?.toLocaleString() ?? "—"}
              </dd>
            </dl>
          </div>
        </div>
      </div>

      {order.shippingName ||
        order.shippingAddress ||
        order.shippingCity ||
        order.shippingPhone ||
        order.shippingPostalCode ? (
        <div className="bg-white border rounded-xl p-6 mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Shipping &amp; Contact
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">Name</dt>
            <dd className="font-medium">{order.shippingName ?? "—"}</dd>
            <dt className="text-gray-500">Phone</dt>
            <dd className="font-medium">{order.shippingPhone ?? "—"}</dd>
            <dt className="text-gray-500">Address</dt>
            <dd className="font-medium">{order.shippingAddress ?? "—"}</dd>
            <dt className="text-gray-500">City</dt>
            <dd className="font-medium">{order.shippingCity ?? "—"}</dd>
            <dt className="text-gray-500">Postal code</dt>
            <dd className="font-medium">
              {order.shippingPostalCode ?? "—"}
            </dd>
          </dl>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-8 text-sm text-amber-800">
          No shipping information recorded for this order.
        </div>
      )}

      <div className="bg-white border rounded-xl p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Ordered Items
        </h2>
        {order.items.length === 0 ? (
          <p className="text-gray-500">No items.</p>
        ) : (
          <div className="border divide-y">
            {order.items.map((item) => (
              <div key={item.id} className="p-4 flex items-center gap-4">
                {item.product?.image ? (
                  <div className="shrink-0 w-16 h-16 rounded-lg bg-gray-50 overflow-hidden">
                    <img
                      src={item.product.image}
                      alt={item.product.title}
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="shrink-0 w-16 h-16 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-xs">
                    No image
                  </div>
                )}
                <div className="flex-1">
                  <h3 className="font-medium text-gray-900">
                    {item.product?.title ?? "Product unavailable"}
                  </h3>
                  <p className="text-sm text-gray-500">
                    Product #{item.productId}{" "}
                    {item.product?.stock !== null &&
                      item.product.stock === 0 && (
                        <span className="text-red-600">(out of stock)</span>
                      )}
                  </p>
                  <p className="text-sm text-gray-500">
                    Quantity: {item.quantity} &bull; Unit price: Rs.{" "}
                    {item.price.toLocaleString()}
                  </p>
                </div>
                <p className="font-medium text-gray-900">
                  Rs. {(item.price * item.quantity).toLocaleString()}
                </p>
              </div>
            ))}
            <div className="p-4 border-t flex justify-between font-bold text-gray-900">
              <span>Items total</span>
              <span>Rs. {itemTotal.toLocaleString()}</span>
            </div>
          </div>
        )}
      </div>

      {order.stockReservations.length > 0 ? (
        <div className="bg-white border rounded-xl p-6 mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Stock Reservations
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm divide-y">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-left text-gray-500">Product</th>
                  <th className="p-3 text-left text-gray-500">Quantity</th>
                  <th className="p-3 text-left text-gray-500">Status</th>
                  <th className="p-3 text-left text-gray-500">Expires</th>
                </tr>
              </thead>
              <tbody>
                {order.stockReservations.map((reservation) => (
                  <tr key={reservation.id} className="hover:bg-gray-50">
                    <td className="p-3">
                      {reservation.product?.title ?? (
                        <span>Product #{reservation.id}</span>
                      )}
                    </td>
                    <td className="p-3">{reservation.quantity}</td>
                    <td className={reservationStatusClass(reservation.status)}>
                      {reservation.status}
                    </td>
                    <td className="p-3">
                      {new Date(reservation.expiresAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {attempts.length > 0 ? (
        <div className="bg-white border rounded-xl p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Payment Attempts
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm divide-y">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-3 text-left text-gray-500">Attempt</th>
                  <th className="p-3 text-left text-gray-500">Provider</th>
                  <th className="p-3 text-left text-gray-500">Status</th>
                  <th className="p-3 text-left text-gray-500">Created</th>
                  <th className="p-3 text-left text-gray-500">Reason</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => (
                  <tr key={attempt.id} className="hover:bg-gray-50">
                    <td className="p-3 font-medium">
                      #{attempt.attemptNumber}
                    </td>
                    <td className="p-3">{attempt.provider}</td>
                    <td className={attemptStatusClass(attempt.status)}>
                      {attempt.status}
                    </td>
                    <td className="p-3">
                      {new Date(attempt.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3 text-gray-500">
                      {attempt.failureReason ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function adminOrderStatusClass(status: string): string {
  const base = "font-medium";
  if (status === "DELIVERED") return `${base} text-green-700`;
  if (status === "CANCELLED") return `${base} text-red-700`;
  if (status === "SHIPPED") return `${base} text-blue-700`;
  if (status === "PROCESSING") return `${base} text-yellow-700`;
  return `${base} text-gray-900`;
}

function adminPaymentStatusClass(status: string | null): string {
  const base = "font-medium";
  if (status === "PAID") return `${base} text-green-700`;
  if (status === "FAILED") return `${base} text-red-700`;
  if (status === "PENDING") return `${base} text-yellow-700`;
  return `${base} text-gray-900`;
}

function attemptStatusClass(status: string): string {
  const base = "p-3 font-medium";
  if (status === "SUCCEEDED") return `${base} text-green-700`;
  if (status === "FAILED") return `${base} text-red-700`;
  if (status === "PENDING") return `${base} text-yellow-700`;
  return `${base} text-gray-500`;
}

function reservationStatusClass(status: string): string {
  const base = "p-3 font-medium";
  if (status === "CONSUMED") return `${base} text-green-700`;
  if (status === "RELEASED") return `${base} text-gray-500`;
  return `${base} text-yellow-700`;
}
