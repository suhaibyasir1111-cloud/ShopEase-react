"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, X, ChevronRight } from "lucide-react";

const navItems = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/inventory", label: "Inventory" },
  { href: "/admin/ai/chat", label: "AI Chat" },
];

export function AdminNavLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isActive =
    pathname === href ||
    (href !== "/" && pathname.startsWith(`${href}/`));

  return (
    <Link
      href={href}
      className={`
        flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition
        ${isActive
          ? "bg-blue-900/30 text-blue-100 shadow-sm"
          : "text-blue-200 hover:bg-blue-900/20 hover:text-white"}
      `}
    >
      {children}
      {isActive && <ChevronRight size={14} className="ml-auto shrink-0 opacity-50" />}
    </Link>
  );
}

export default function AdminSidebar({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Mobile drawer overlay */}
      <div className="lg:hidden fixed inset-0 z-40" aria-hidden={!isDrawerOpen}>
        <div
          className={`fixed inset-y-0 left-0 z-50 w-72 bg-gray-900 text-white transform transition-transform duration-280 ease-in-out ${
            isDrawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
          role="navigation"
          aria-label="Admin navigation"
        >
          <div className="flex items-center justify-between px-4 py-4">
            <h2 className="font-bold text-xl">ShopEase Admin</h2>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(false)}
              className="rounded p-2 hover:bg-gray-800"
              aria-label="Close navigation menu"
            >
              <X size={22} />
            </button>
          </div>
          <nav className="px-4 space-y-1">
            {navItems.map((item) => (
              <AdminNavLink key={item.href} href={item.href}>
                {item.label}
              </AdminNavLink>
            ))}
          </nav>
          <div className="mt-auto p-4 border-t border-gray-800">
            <p className="text-xs text-gray-400">Signed in as administrator</p>
          </div>
        </div>
        {isDrawerOpen && (
          <button
            type="button"
            onClick={() => setIsDrawerOpen(false)}
            className="fixed inset-0 z-40 bg-black/60"
            aria-hidden="true"
          />
        )}
      </div>

      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col shrink-0 bg-gray-900 text-white">
        <div className="p-4">
          <h2 className="mb-6 font-bold text-xl">ShopEase Admin</h2>
          <nav className="space-y-1">
            {navItems.map((item) => (
              <AdminNavLink key={item.href} href={item.href}>
                {item.label}
              </AdminNavLink>
            ))}
          </nav>
        </div>
        <div className="p-4 border-t border-gray-800">
          <p className="text-xs text-gray-400">Signed in as administrator</p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 bg-gray-100 text-gray-900 relative">
        {/* Mobile toolbar */}
        <div className="lg:hidden px-4 py-3 bg-white border-b border-gray-200 flex items-center justify-between">
          <h2 className="font-bold text-lg">ShopEase Admin</h2>
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="rounded p-2 text-gray-900 hover:bg-gray-100"
            aria-expanded={isDrawerOpen}
            aria-controls="admin-mobile-drawer"
            aria-label={isDrawerOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {isDrawerOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        <div className="p-4 sm:p-6 md:p-8">{children}</div>
      </main>
    </div>
  );
}
