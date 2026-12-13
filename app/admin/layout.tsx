import Link from "next/link";
import type { ReactNode } from "react";
import auth from "../lib/auth";
import { redirect } from "next/navigation";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
})

{
  const user= await auth();
  if (!user){
    redirect("/login")
  } 
  if (user.role!=="ADMIN"){
    redirect("/")
  }
  
  
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="w-full shrink-0 bg-gray-900 p-4 text-white sm:p-6 lg:w-64">
        <h2 className="mb-4 text-xl font-bold sm:mb-8">
          ShopEase Admin
        </h2>

        <nav className="flex flex-row flex-wrap gap-4 lg:flex-col lg:gap-5">
          <Link href="/admin/overview">Overview</Link>
          <Link href="/admin/products">Products</Link>
          <Link href="/admin/orders">Orders</Link>
        </nav>
      </aside>

      <main className="min-w-0 flex-1 bg-gray-100 p-4 text-gray-900 sm:p-6 md:p-8">
        
        {children}
      </main>
    </div>
  );
}