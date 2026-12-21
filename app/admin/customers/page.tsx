"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

type Customer = {
  id: number;
  email: string;
  role: string;
  orderCount: number;
  totalOrderValue: number;
};

type CustomersResponse = {
  customers: Customer[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        search,
        page: String(page),
        pageSize: String(pageSize),
      });
      const response = await fetch(`/api/admin/customers?${params}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Customers could not be loaded.");
      const data: CustomersResponse = await response.json();
      setCustomers(data.customers);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load customers.");
    } finally {
      setLoading(false);
    }
  }, [search, page, pageSize]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      await Promise.resolve();
      if (mounted) void loadCustomers();
    };
    void init();
    return () => { mounted = false; };
  }, [loadCustomers]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="p-6 sm:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Customer Management</h1>
          <p className="text-gray-500">
            View registered customers and their order history.
          </p>
        </div>
        <Link
          href="/admin/orders"
          className="text-sm font-medium text-blue-600 hover:underline"
        >
          Back to orders
        </Link>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 text-red-700 text-sm mb-6">
          {error}
        </div>
      )}

      <div className="flex gap-3 mb-6">
        <div className="relative flex-1 sm:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 size-5" />
          <input
            id="customer-search"
            type="search"
            placeholder="Search by email..."
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value);
              setPage(1);
            }}
            className="border rounded-lg pl-9 pr-3 py-2 w-full text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="overflow-x-auto border border-gray-200 rounded-lg">
        <table className="w-full text-left border-collapse">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-3 text-gray-500 text-sm font-medium">ID</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Email</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Role</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Orders</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Total spent</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-gray-500">
                  Loading customers...
                </td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-6 text-center text-gray-500">
                  No customers found.
                </td>
              </tr>
            ) : (
              customers.map((customer) => (
                <tr key={customer.id} className="hover:bg-gray-50">
                  <td className="p-3 text-sm font-medium">#{customer.id}</td>
                  <td className="p-3 text-sm">{customer.email}</td>
                  <td className="p-3 text-sm">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                        customer.role === "ADMIN"
                          ? "bg-blue-100 text-blue-700"
                          : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {customer.role}
                    </span>
                  </td>
                  <td className="p-3 text-sm">
                    {customer.orderCount}
                  </td>
                  <td className="p-3 font-medium">
                    Rs. {customer.totalOrderValue.toLocaleString()}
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
            Showing <span className="font-medium">{customers.length}</span> of{" "}
            <span className="font-medium">{total}</span> customers
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1 || loading}
              className="rounded-l border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
            >
              Prev
            </button>
            <span className="px-3 py-2 text-sm text-gray-500">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="rounded-r border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
