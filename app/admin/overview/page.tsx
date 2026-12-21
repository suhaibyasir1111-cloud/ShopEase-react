"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Title,
} from "chart.js";
import { Line } from "react-chartjs-2";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Title
);

type DashboardData = {
  totals: {
    totalOrders: number;
    totalCustomers: number;
    totalProducts: number;
    paidOrders: number;
    pendingPayments: number;
    failedPayments: number;
    paidRevenue: number;
    codRevenue: number;
    totalRevenue: number;
    lowStockProducts: number;
    outOfStockProducts: number;
  };
  salesOverTime: Array<{ date: string; value: number }>;
  recentOrders: Array<{
    id: number;
    customer: string;
    total: number;
    status: string;
    paymentMethod: string;
    paymentStatus: string;
    createdAt: string;
    itemCount: number;
  }>;
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    fetch("/api/admin/dashboard", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    })
      .then((response) => {
        if (!response.ok) throw new Error("Failed to load dashboard data");
        return response.json();
      })
      .then((json: DashboardData) => {
        if (mounted) setData(json);
      })
      .catch((err) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : "Unable to load data.");
          setLoading(false);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="p-6 sm:p-8">
        <h1 className="text-3xl font-bold text-gray-900">Dashboard Overview</h1>
        <p className="text-gray-500">Loading dashboard data...</p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 sm:p-8">
        <h1 className="text-3xl font-bold text-gray-900">Dashboard Overview</h1>
        <p className="text-red-600">{error}</p>
      </div>
    );
  }

  const t = data.totals;

  return (
    <div className="p-6 sm:p-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">
          Dashboard Overview
        </h1>
        <p className="text-gray-500">
          Real-time store metrics computed from the database.
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Orders"
          value={t.totalOrders.toLocaleString()}
          subtitle="All orders"
          icon="shopping-bag"
        />
        <StatCard
          title="Total Customers"
          value={t.totalCustomers.toLocaleString()}
          subtitle="Registered buyers"
          icon="user"
        />
        <StatCard
          title="Total Products"
          value={t.totalProducts.toLocaleString()}
          subtitle="In catalog"
          icon="package"
        />
        <StatCard
          title="Total Revenue"
          value={`Rs. ${t.totalRevenue.toLocaleString()}`}
          subtitle="Paid + delivered COD"
          icon="package"
          accent="green"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Sales chart */}
        <div className="lg:col-span-2 bg-white border rounded-xl p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">
            Sales Over Last 30 Days
          </h2>
          <div className="h-64 w-full">
            <Line
              data={{
                labels: data.salesOverTime.map((d) => d.date),
                datasets: [
                  {
                    label: "Revenue (Rs.)",
                    data: data.salesOverTime.map((d) => d.value),
                    fill: true,
                    backgroundColor: "rgba(59, 130, 246, 0.1)",
                    borderColor: "rgb(59, 130, 246)",
                    pointBackgroundColor: "rgb(59, 130, 246)",
                    pointBorderColor: "#fff",
                    pointBorderWidth: 2,
                    pointRadius: 3,
                    tension: 0.3,
                  },
                ],
              }}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  title: {
                    display: true,
                    text: "Revenue recognized from paid and delivered-COD orders",
                  },
                },
                scales: {
                  y: {
                    beginAtZero: true,
                    ticks: {
                      callback: (value: unknown) => `Rs. ${Number(value)}`,
                    },
                  },
                },
              }}
            />
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Revenue only counts orders with a PAID payment (mock card) or
            delivered COD orders. Failed and pending payments are excluded.
          </p>
        </div>

        {/* Quick totals */}
        <div className="lg:col-span-1 space-y-4">
          <MiniCard
            title="Paid Orders"
            value={t.paidOrders.toLocaleString()}
            note="Mock card payments completed"
            accent="green"
          />
          <MiniCard
            title="Pending Payments"
            value={t.pendingPayments.toLocaleString()}
            note="Awaiting payment result"
            accent="yellow"
          />
          <MiniCard
            title="Failed Payments"
            value={t.failedPayments.toLocaleString()}
            note="Payment did not complete"
            accent="red"
          />
          <MiniCard
            title="Low Stock (< 5)"
            value={t.lowStockProducts.toLocaleString()}
            note="Products needing restock"
            accent="orange"
          />
          <MiniCard
            title="Out of Stock"
            value={t.outOfStockProducts.toLocaleString()}
            note="Products unavailable"
            accent="red"
          />
        </div>
      </div>

      {/* Revenue split */}
      <div className="bg-white border rounded-xl p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Revenue Recognition
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 text-sm">
          <dt className="text-gray-500">Paid revenue (mock card)</dt>
          <dd className="font-medium text-green-700">
            Rs. {t.paidRevenue.toLocaleString()}
          </dd>
          <dt className="text-gray-500">COD revenue (delivered)</dt>
          <dd className="font-medium text-blue-700">
            Rs. {t.codRevenue.toLocaleString()}
          </dd>
          <dt className="text-gray-500">Total recognized revenue</dt>
          <dd className="font-bold text-gray-900">
            Rs. {t.totalRevenue.toLocaleString()}
          </dd>
        </dl>
        <p className="mt-3 text-xs text-gray-500">
          Failed and pending payments are never counted as revenue. COD revenue
          is recognized only when the order is marked delivered.
        </p>
      </div>

      {/* Recent orders */}
      <div className="bg-white border rounded-xl">
        <div className="flex items-center justify-between border-b p-6">
          <h2 className="text-lg font-semibold text-gray-900">Recent Orders</h2>
          <Link
            href="/admin/orders"
            className="text-sm font-medium text-blue-600 hover:underline"
          >
            View all orders
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50">
              <tr>
                <th className="p-3 text-gray-500 text-sm font-medium">Order</th>
                <th className="p-3 text-gray-500 text-sm font-medium">Customer</th>
                <th className="p-3 text-gray-500 text-sm font-medium">Total</th>
                <th className="p-3 text-gray-500 text-sm font-medium">Payment</th>
                <th className="p-3 text-gray-500 text-sm font-medium">Status</th>
                <th className="p-3 text-gray-500 text-sm font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-gray-500">
                    No recent orders.
                  </td>
                </tr>
              ) : (
                data.recentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-gray-50">
                    <td className="p-3">
                      <Link
                        href={`/admin/orders/${o.id}`}
                        className="font-medium text-blue-600 hover:underline"
                      >
                        #{o.id}
                      </Link>
                    </td>
                    <td className="p-3 text-sm">{o.customer}</td>
                    <td className="p-3 font-medium">Rs. {o.total.toLocaleString()}</td>
                    <td className="p-3 text-sm">
                      {o.paymentMethod === "COD"
                        ? "Cash on Delivery"
                        : o.paymentMethod}
                    </td>
                    <td className="p-3 text-sm">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                          o.paymentStatus === "PAID"
                            ? "bg-green-100 text-green-700"
                            : o.paymentStatus === "FAILED"
                            ? "bg-red-100 text-red-700"
                            : o.paymentStatus === "PENDING"
                            ? "bg-yellow-100 text-yellow-700"
                            : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {o.paymentStatus}
                      </span>
                    </td>
                    <td className="p-3 text-sm text-gray-500">
                      {new Date(o.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  subtitle,
  icon,
  accent,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: string;
  accent?: "green" | "yellow" | "red" | "orange";
}) {
  const accentClasses = {
    green: "bg-green-50 text-green-700",
    yellow: "bg-yellow-50 text-yellow-700",
    red: "bg-red-50 text-red-700",
    orange: "bg-orange-50 text-orange-700",
  }[accent ?? "green"];

  return (
    <div className="bg-white border rounded-xl p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900">{value}</p>
          <p className="text-xs text-gray-400 mt-1">{subtitle}</p>
        </div>
        <div className={`rounded-lg p-2 ${accentClasses}`}>
          {icon === "shopping-bag" && (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
          )}
          {icon === "user" && (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          )}
          {icon === "package" && (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}

function MiniCard({
  title,
  value,
  note,
  accent,
}: {
  title: string;
  value: string;
  note: string;
  accent: "green" | "yellow" | "red" | "orange";
}) {
  const accentClasses = {
    green: "bg-green-50 text-green-700",
    yellow: "bg-yellow-50 text-yellow-700",
    red: "bg-red-50 text-red-700",
    orange: "bg-orange-50 text-orange-700",
  }[accent];

  return (
    <div className="bg-white border rounded-lg p-4 flex items-center gap-3">
      <div className={`rounded p-2 ${accentClasses}`}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <div>
        <p className="text-sm font-medium text-gray-900">{title}</p>
        <p className="text-xs text-gray-500">{note}</p>
      </div>
      <div className="ml-auto text-2xl font-bold">{value}</div>
    </div>
  );
}
