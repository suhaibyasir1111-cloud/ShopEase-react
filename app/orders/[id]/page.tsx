import { notFound, redirect } from "next/navigation";
import Link from "next/link";

import auth from "@/app/lib/auth";
import prisma from "@/app/lib/prisma";

type OrderView = {
  id: number;
  userId: number;
  total: number;
  status: string;
  createdAt: Date;
  shippingName: string | null;
  shippingPhone: string | null;
  shippingAddress: string | null;
  shippingCity: string | null;
  shippingPostalCode: string | null;
  items: Array<{
    id: number;
    productId: number;
    quantity: number;
    price: number;
    product: { id: number; title: string; image: string | null } | null;
  }>;
  payment: {
    id: number;
    method: string;
    status: string;
    amount: number;
    createdAt: Date;
    checkoutKey: string | null;
  } | null;
};

export default async function OrderDetailsPage({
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

  const order = (await prisma.order.findFirst({
    where: { id: orderId, userId: currentUser.id },
    include: {
      items: {
        include: {
          product: {
            select: { id: true, title: true, image: true },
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
          createdAt: true,
          checkoutKey: true,
        },
      },
    },
  })) as OrderView | null;

  if (!order) {
    notFound();
  }

  const attempts =
    order.payment !== null
      ? (await prisma.paymentAttempt.findMany({
          where: { paymentId: order.payment.id },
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
        })) as Array<{
          id: number;
          attemptNumber: number;
          status: string;
          provider: string;
          failureReason: string | null;
          createdAt: Date;
          completedAt: Date | null;
        }>
      : [];

  const itemTotal = order.items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  const hasShipping =
    !!order.shippingName ||
    !!order.shippingAddress ||
    !!order.shippingCity ||
    !!order.shippingPhone ||
    !!order.shippingPostalCode;

  return (
    <main className="max-w-4xl mx-auto p-6 sm:p-10 min-h-screen">
      <nav className="mb-8 flex items-center gap-2 text-sm text-gray-500">
        <Link
          href="/orders"
          className="hover:underline focus-visible:underline"
        >
          My Orders
        </Link>
        <span aria-hidden="true">›</span>
        <span className="text-gray-900">Order #{order.id}</span>
      </nav>

      <h1 className="mb-6 text-2xl font-bold text-gray-900 sm:text-3xl">
        Order Details
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white border rounded-xl p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Order Information
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">Order ID</dt>
            <dd className="font-medium">#{order.id}</dd>
            <dt className="text-gray-500">Order date</dt>
            <dd className="font-medium">
              {new Date(order.createdAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </dd>
            <dt className="text-gray-500">Order status</dt>
            <dd className={orderStatusClass(order.status)}>
              {order.status}
            </dd>
            <dt className="text-gray-500">Total amount</dt>
            <dd className="font-medium text-gray-900">
              Rs. {order.total.toLocaleString()}
            </dd>
          </dl>
        </div>

        <div className="bg-white border rounded-xl p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Payment
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">Payment method</dt>
            <dd className="font-medium">
              {paymentMethodLabel(order.payment?.method ?? null)}
            </dd>
            <dt className="text-gray-500">Payment status</dt>
            <dd className={paymentStatusClass(order.payment?.status ?? null)}>
              {order.payment?.status ?? "—"}
            </dd>
            <dt className="text-gray-500">Paid amount</dt>
            <dd className="font-medium text-gray-900">
              Rs. {order.payment?.amount?.toLocaleString() ?? "—"}
            </dd>
          </dl>
          {order.payment &&
            order.payment.status === "FAILED" && (
              <div className="mt-4">
                <Link
                  href="/cart"
                  className="text-sm text-blue-600 hover:underline"
                >
                  Go to cart to place the order again
                </Link>
              </div>
            )}
        </div>
      </div>

      {hasShipping && (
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
                    Product #{item.productId} &bull; Quantity: {item.quantity}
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

      {attempts.length > 0 && (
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
                    <td className="p-3 font-medium">#{attempt.attemptNumber}</td>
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
      )}

      <div className="mt-8 flex gap-3">
        <Link
          href="/orders"
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          ← Back to My Orders
        </Link>
        <Link
          href="/productss"
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Continue Shopping
        </Link>
      </div>
    </main>
  );
}

function orderStatusClass(status: string): string {
  const base = "font-medium";
  if (status === "DELIVERED") return `${base} text-green-700`;
  if (status === "CANCELLED") return `${base} text-red-700`;
  return `${base} text-gray-900`;
}

function paymentMethodLabel(method: string | null): string {
  if (method === "COD") return "Cash on Delivery";
  if (method === "MOCK_CARD") return "Mock Card";
  return "—";
}

function paymentStatusClass(status: string | null): string {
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
  return `${base} text-yellow-700`;
}
