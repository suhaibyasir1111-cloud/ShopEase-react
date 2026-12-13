"use client";

import { useState } from "react";
import { Menu, ShoppingCart, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCart } from "@/contexts/cartcontext";

export default function Navbar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { cart } = useCart();
  const itemCount = cart.reduce((total, item) => total + item.quantity, 0);

  function handleSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    if (!query) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set("search", query);
    setIsMobileMenuOpen(false);
    router.push(`/productss?${params.toString()}`);
  }

  function handleSort(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", value);
    setIsMobileMenuOpen(false);
    router.push(`/productss?${params.toString()}`);
  }

  const cartLink = (
    <Link
      href="/cart"
      aria-label={`View cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}
      onClick={() => setIsMobileMenuOpen(false)}
      className="relative inline-flex min-h-10 items-center gap-2 rounded px-2 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <ShoppingCart aria-hidden="true" size={22} />
      <span className="hidden lg:inline">Cart</span>
      <span
        key={itemCount}
        className="cart-badge min-w-5 rounded-full bg-white px-1.5 text-center text-xs font-bold leading-5 text-blue-700"
      >
        {itemCount}
      </span>
    </Link>
  );

  const authLinks = (
    <div className="flex items-center gap-2 text-sm sm:gap-3">
      <Link
        href="/login"
        className="rounded px-2 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:active:scale-100"
        onClick={() => setIsMobileMenuOpen(false)}
      >
        Login
      </Link>
      <Link
        href="/register"
        className="rounded px-2 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:active:scale-100"
        onClick={() => setIsMobileMenuOpen(false)}
      >
        Register
      </Link>
    </div>
  );

  const searchForm = (inputId: string, mobile = false) => (
    <form
      onSubmit={handleSearch}
      role="search"
      className={`flex min-w-0 gap-2 ${mobile ? "flex-1 gap-1" : ""}`}
    >
      <label className="sr-only" htmlFor={inputId}>
        Search products
      </label>
      <input
        id={inputId}
        type="search"
        placeholder="Search products..."
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        className={`min-w-0 flex-1 rounded bg-white px-3 py-2 text-black ${
          mobile ? "" : "lg:w-44 lg:flex-none xl:w-56"
        }`}
      />
      <button
        type="submit"
        className={`shrink-0 rounded bg-blue-800 px-4 py-2 transition-colors duration-150 hover:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none ${
          mobile ? "px-2" : ""
        }`}
      >
        Search
      </button>
    </form>
  );

  const sortSelect = (selectId: string, mobile = false) => (
    <div className={mobile ? "w-32 shrink-0" : ""}>
      <label className="sr-only" htmlFor={selectId}>
        Sort products by price
      </label>
      <select
        id={selectId}
        value={searchParams.get("sort") || "asc"}
        onChange={(event) => handleSort(event.currentTarget.value)}
        className={`w-full rounded border p-2 text-black ${
          mobile ? "" : "lg:w-auto"
        }`}
      >
        <option value="asc">Price: Low to High</option>
        <option value="desc">Price: High to Low</option>
      </select>
    </div>
  );

  const mobileMenuLinkClasses =
    "block rounded px-3 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none motion-reduce:active:scale-100";

  return (
    <nav
      aria-label="Main navigation"
      className="relative z-20 bg-blue-600 p-3 text-white sm:p-4"
    >
      <div className="mx-auto max-w-6xl">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <Link
            href="/"
            className="shrink-0 rounded text-xl font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:text-2xl"
          >
            ShopEase
          </Link>

          <div className="flex items-center gap-1 sm:gap-3">
            <div className="hidden lg:block">{authLinks}</div>
            {cartLink}
            <button
              type="button"
              aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-menu"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              className="rounded p-2 transition-colors duration-150 hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white lg:hidden motion-reduce:transition-none"
            >
              {isMobileMenuOpen ? (
                <X aria-hidden="true" size={24} />
              ) : (
                <Menu aria-hidden="true" size={24} />
              )}
            </button>
          </div>
        </div>

        <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)_8rem] items-center gap-2 lg:hidden">
          {searchForm("mobile-product-search", true)}
          {sortSelect("mobile-product-sort", true)}
        </div>

        <div className="hidden min-w-0 flex-1 flex-wrap items-center justify-end gap-3 lg:flex xl:gap-5">
          <Link
            href="/"
            className="rounded px-2 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            Home
          </Link>
          <Link
            href="/productss"
            className="rounded px-2 py-2 transition-colors duration-150 hover:bg-blue-700 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            Products
          </Link>
          {searchForm("desktop-product-search")}
          {sortSelect("desktop-product-sort")}
        </div>
      </div>

      <div
        id="mobile-menu"
        aria-hidden={!isMobileMenuOpen}
        data-state={isMobileMenuOpen ? "open" : "closed"}
        className="mobile-menu absolute inset-x-0 top-full z-50 px-3 sm:px-4 lg:hidden"
      >
        <div className="mx-auto max-w-6xl space-y-1 rounded-b-lg bg-blue-600 p-3 shadow-lg">
          <Link
            href="/productss"
            onClick={() => setIsMobileMenuOpen(false)}
            className={mobileMenuLinkClasses}
          >
            Products
          </Link>
          <div className="border-t border-blue-500 pt-1">
            {authLinks}
          </div>
        </div>
      </div>
    </nav>
  );
}
