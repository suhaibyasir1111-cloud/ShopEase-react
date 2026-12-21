"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

type InventoryItem = {
  id: number;
  title: string;
  category: string;
  stock: number;
  reserved: number;
  available: number;
  status: string;
};

type InventoryResponse = {
  inventory: InventoryItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export default function AdminInventoryPage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        search,
        filter,
        page: String(page),
        pageSize: String(pageSize),
      });
      const response = await fetch(`/api/admin/inventory?${params}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Inventory could not be loaded.");
      const data: InventoryResponse = await response.json();
      setInventory(data.inventory);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load inventory.");
    } finally {
      setLoading(false);
    }
  }, [search, filter, page, pageSize]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      await Promise.resolve();
      if (mounted) void loadInventory();
    };
    void init();
    return () => { mounted = false; };
  }, [loadInventory]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const statusClass = (status: string) => {
    if (status === "out-of-stock")
      return "bg-red-100 text-red-700";
    if (status === "low-stock") return "bg-yellow-100 text-yellow-700";
    return "bg-green-100 text-green-700";
  };

  return (
    <div className="p-6 sm:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Inventory Management</h1>
          <p className="text-gray-500">
            Monitor stock levels, active reservations, and availability.
          </p>
        </div>
        <Link
          href="/admin/products"
          className="text-sm font-medium text-blue-600 hover:underline"
        >
          Back to products
        </Link>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 text-red-700 text-sm mb-6">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1 sm:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 size-5" />
          <input
            id="inventory-search"
            type="search"
            placeholder="Search by product or category..."
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value);
              setPage(1);
            }}
            className="border rounded-lg pl-9 pr-3 py-2 w-full text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <select
          value={filter}
          onChange={(event) => {
            setFilter(event.currentTarget.value);
            setPage(1);
          }}
          className="border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="all">All products</option>
          <option value="in-stock">In stock</option>
          <option value="low-stock">Low stock (&lt; 5)</option>
          <option value="out-of-stock">Out of stock</option>
        </select>
      </div>

      <div className="overflow-x-auto border border-gray-200 rounded-lg">
        <table className="w-full text-left border-collapse">
          <thead className="bg-gray-100">
            <tr>
              <th className="p-3 text-gray-500 text-sm font-medium">Product</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Category</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Stock</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Reserved</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Available</th>
              <th className="p-3 text-gray-500 text-sm font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-gray-500">
                  Loading inventory...
                </td>
              </tr>
            ) : inventory.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-6 text-center text-gray-500">
                  No products found.
                </td>
              </tr>
            ) : (
              inventory.map((item) => (
                <tr key={item.id} className="hover:bg-gray-50">
                  <td className="p-3 text-sm font-medium">
                    {item.title}
                  </td>
                  <td className="p-3 text-sm">{item.category}</td>
                  <td className="p-3 text-sm">{item.stock}</td>
                  <td className="p-3 text-sm">{item.reserved}</td>
                  <td className="p-3 font-medium">{item.available}</td>
                  <td className="p-3 text-sm">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${statusClass(item.status)}`}>
                      {item.status.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                    </span>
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
            Showing <span className="font-medium">{inventory.length}</span> of{" "}
            <span className="font-medium">{total}</span> products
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
