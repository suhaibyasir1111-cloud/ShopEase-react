import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";

import prisma from "@/app/lib/prisma";
import Navbar from "@/components/navbar";
import ProductCard from "@/components/productcard";
import SectionReveal from "@/components/section-reveal";
export default async function Home() {
  const [featured, categories, newArrivals] = await Promise.all([
    prisma.product.findMany({
      where: { stock: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    prisma.product.groupBy({
      by: ["category"],
      _count: { category: true },
      where: { stock: { gt: 0 } },
      orderBy: { _count: { category: "desc" } },
    }),
    prisma.product.findMany({
      where: { stock: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
  ]);

  return (
    <>
      <Navbar />

      <section className="relative bg-gradient-to-br from-blue-600 via-blue-700 to-blue-900 text-white overflow-hidden">
        <div className="absolute inset-0" aria-hidden="true">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[600px] bg-blue-500 rounded-full mix-blend-multiply filter blur-[120px] opacity-20 -translate-y-[15%]" />
          <div className="absolute bottom-0 right-1/2 -translate-x-1/2 w-[500px] h-[500px] bg-blue-800 rounded-full mix-blend-multiply filter blur-[120px] opacity-30 -translate-y-[15%]" />
        </div>
        <div className="relative mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-20 sm:py-28 text-center">
          <SectionReveal className="mb-6 animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm animate-fade-up animate-delay-200">
              <span className="relative flex h-2 w-2">
                <span className="animate-pulse absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
              </span>
              Open for wholesale orders
            </span>
          </SectionReveal>
          <SectionReveal className="mb-6 animate-fade-up animate-delay-200">
            <h1 className="inline-block text-4xl font-bold tracking-tight sm:text-6xl">
              ShopEase<br />
              <span className="text-blue-100">Quality products, delivered with ease</span>
            </h1>
          </SectionReveal>
          <SectionReveal className="mb-10 animate-fade-up animate-delay-400">
            <p className="text-lg text-blue-100 max-w-2xl mx-auto">
              Stock up your store with curated inventory at competitive prices.
              Secure checkout, flexible payment options, and fast order
              processing for resellers and shoppers alike.
            </p>
          </SectionReveal>
          <SectionReveal className="animate-fade-up animate-delay-400">
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Link
                href="/productss"
                className="flex items-center justify-center gap-2 rounded-xl bg-white px-8 py-4 text-sm font-semibold text-blue-600 shadow-lg hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-95 transition"
              >
                Shop Products <ArrowRight size={18} />
              </Link>
              <Link
                href="/cart"
                className="flex items-center justify-center gap-2 rounded-xl border border-white px-8 py-4 text-sm font-semibold text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-95 transition"
              >
                View Cart
              </Link>
            </div>
          </SectionReveal>
        </div>
      </section>

      <SectionReveal>
        <section className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-16 sm:py-20">
          <div className="flex items-center justify-between mb-10">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">
                Featured products
              </h2>
              <p className="text-gray-500">Ready to ship today</p>
            </div>
            <Link
              href="/productss"
              className="text-sm font-semibold text-blue-600 hover:underline focus-visible:underline"
            >
              View all <ChevronRight size={16} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-6">
            {featured.length === 0 ? (
              <p className="col-span-full text-center text-gray-500">
                No featured products available right now.
              </p>
            ) : (
              featured.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))
            )}
          </div>
        </section>
      </SectionReveal>

      <SectionReveal>
        <section className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-16 bg-gray-50">
          <div className="flex items-center justify-between mb-10">
            <h2 className="text-2xl font-bold text-gray-900">
              Shop by category
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {categories.map(({ category, _count }) => (
              <Link
                key={category}
                href={`/productss?category=${encodeURIComponent(category)}`}
                className="group block rounded-xl border border-gray-200 bg-white p-4 text-center hover:border-blue-300 hover:shadow-md focus-within:ring-2 focus-within:ring-blue-500 transition"
              >
                <h3 className="font-semibold text-gray-900 group-hover:text-blue-600">
                  {category}
                </h3>
                <p className="text-sm text-gray-500">
                  {_count.category} product{_count.category !== 1 ? "s" : ""}
                  available
                </p>
              </Link>
            ))}
          </div>
        </section>
      </SectionReveal>

      <SectionReveal>
        <section className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-16 sm:py-20">
          <div className="flex items-center justify-between mb-10">
            <h2 className="text-2xl font-bold text-gray-900">
              New arrivals
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {newArrivals.length === 0 ? (
              <p className="col-span-full text-center text-gray-500">
                No new arrivals yet.
              </p>
            ) : (
              newArrivals.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))
            )}
          </div>
        </section>
      </SectionReveal>

      <section className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-16 sm:py-24">
        <div className="bg-blue-900 rounded-2xl p-8 sm:p-12 text-white overflow-hidden relative">
          <SectionReveal className="relative z-10 animate-fade-up">
            <h2 className="text-2xl font-bold sm:text-3xl mb-3">
              Why resellers choose ShopEase
            </h2>
            <p className="text-blue-100 mb-8 max-w-xl">
              Quality inventory, transparent pricing, and a checkout experience
              built for bulk buyers.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <h3 className="font-semibold mb-2">Curated stock</h3>
                <p className="text-sm text-blue-200">
                  Hand-selected products with real inventory levels.
                </p>
              </div>
              <div>
                <h3 className="font-semibold mb-2">Secure checkout</h3>
                <p className="text-sm text-blue-200">
                  Cash on delivery or simulated card payment with order tracking.
                </p>
              </div>
              <div>
                <h3 className="font-semibold mb-2">Order history</h3>
                <p className="text-sm text-blue-200">
                  Your orders persist in your account across logins.
                </p>
              </div>
            </div>
          </SectionReveal>
        </div>
      </section>

      <footer className="border-t border-gray-200 bg-gray-900 text-white mt-auto">
        <div className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-16 py-12">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-8 mb-10">
            <div className="col-span-full lg:col-span-auto">
              <h2 className="text-xl font-bold tracking-tight">ShopEase</h2>
              <p className="mt-3 text-sm text-blue-200">
                Your everyday shopping companion — quality products for resellers
                and shoppers.
              </p>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Shop</h3>
              <ul className="space-y-2 text-sm text-blue-200">
                <li>
                  <Link href="/" className="hover:text-white">
                    Home
                  </Link>
                </li>
                <li>
                  <Link href="/productss" className="hover:text-white">
                    Products
                  </Link>
                </li>
                <li>
                  <Link href="/cart" className="hover:text-white">
                    Cart
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Account</h3>
              <ul className="space-y-2 text-sm text-blue-200">
                <li>
                  <Link href="/login" className="hover:text-white">
                    Login
                  </Link>
                </li>
                <li>
                  <Link href="/register" className="hover:text-white">
                    Register
                  </Link>
                </li>
                <li>
                  <Link href="/orders" className="hover:text-white">
                    My Orders
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="font-semibold mb-4">Contact</h3>
              <ul className="space-y-2 text-sm text-blue-200">
                <li>Email: info@shopease.example</li>
                <li>Customer Support</li>
              </ul>
            </div>
          </div>

          <div className="border-t border-gray-800 pt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-sm text-blue-200">
            <p> {new Date().getFullYear()} ShopEase. All rights reserved.</p>
            <p>Demo wholesale/reseller storefront — no real payments processed.</p>
          </div>
        </div>
      </footer>
    </>
  );
}
