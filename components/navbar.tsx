"use client";
import {useCart} from "@/contexts/cartcontext";
import Link from "next/link";
import { usePathname , useRouter,useSearchParams} from "next/navigation";
import { useState } from "react";
import { Menu, X } from "lucide-react";

export default function Navbar() {
  const pathname= usePathname();
  const router = useRouter();
  const searchparams = useSearchParams();
  const [search , setSearch]=useState("");
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const {cart } = useCart();
  function handleSearch(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();

  const query = search.trim();

  if (!query) return;

  const params = new URLSearchParams(searchparams.toString());

  params.set("search", query);

  setIsMobileMenuOpen(false);
  router.push(`/productss?${params.toString()}`);
   //router.push(`/productss?search=${encodeURIComponent(query)}`);
}

  function handleSort(value: string) {
    const params = new URLSearchParams (searchparams.toString());
    params.set("sort", value);
    setIsMobileMenuOpen(false);
    router.push(`${pathname}?${params.toString()}`);
  }
  return (
    <nav className="bg-blue-600 text-white p-4">
      <div className="max-w-6xl mx-auto">

        <div className="flex justify-between items-center">
          <h1 className="text-2xl font-bold">
            ShopEase
          </h1>

          <button
            aria-label="Toggle navigation menu"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-menu"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="lg:hidden p-2 rounded hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
        </div>

        <div className="hidden lg:flex gap-6 items-center">

          <Link href="/">
            Home
          </Link>

          <Link href="/productss">
            Products
          </Link>

          <Link href="/cart">
            Cart ({cart.length})
          </Link>

          <Link href="/login">
            Login
          </Link>

          <form onSubmit={handleSearch} className="flex gap-2 items-center min-w-0">
            <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-white text-black px-3 py-2 rounded w-[220px] min-w-0"
            />
          
            <button
            type="submit"
            className="bg-blue-800 px-4 py-2 rounded"
            >
            Search
            </button>
           </form>

            <select
                defaultValue={searchparams.get("sort") || "asc"}
                onChange={(e) => handleSort(e.target.value)}
                className="border rounded p-2 text-black w-auto"
               >
                <option value="asc">Price: Low to High</option>
                <option value="desc">Price: High to Low</option>
            </select>


        </div>

        <div
          id="mobile-menu"
          className={`lg:hidden mt-4 ${isMobileMenuOpen ? "block" : "hidden"} space-y-4`}
        >
          <Link
            href="/"
            onClick={() => setIsMobileMenuOpen(false)}
            className="block px-4 py-2 rounded hover:bg-blue-700"
          >
            Home
          </Link>
          <Link
            href="/productss"
            onClick={() => setIsMobileMenuOpen(false)}
            className="block px-4 py-2 rounded hover:bg-blue-700"
          >
            Products
          </Link>
          <Link
            href="/cart"
            onClick={() => setIsMobileMenuOpen(false)}
            className="block px-4 py-2 rounded hover:bg-blue-700"
          >
            Cart ({cart.length})
          </Link>
          <Link
            href="/login"
            onClick={() => setIsMobileMenuOpen(false)}
            className="block px-4 py-2 rounded hover:bg-blue-700"
          >
            Login
          </Link>

          <form onSubmit={handleSearch} className="flex flex-col gap-2 min-w-0">
            <input
            type="text"
            placeholder="Search products..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-white text-black px-3 py-2 rounded w-full min-w-0"
            />
            <button
            type="submit"
            className="bg-blue-800 px-4 py-2 rounded w-full"
            >
            Search
            </button>
          </form>

          <select
              defaultValue={searchparams.get("sort") || "asc"}
              onChange={(e) => handleSort(e.target.value)}
              className="border rounded p-2 text-black w-full"
             >
              <option value="asc">Price: Low to High</option>
              <option value="desc">Price: High to Low</option>
          </select>
        </div>

      </div>
    </nav>
  );
}
