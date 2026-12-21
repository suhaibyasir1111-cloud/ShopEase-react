import ProductCard, { type Product } from "@/components/productcard";
import prisma from "@/app/lib/prisma";

type ListingProps = {
  searchParams: Promise<{
    search?: string;
    category?: string;
    sort?: string;
  }>;
};

export default async function ProductListing({
  searchParams,
}: ListingProps) {
  const { search = "", category = "", sort = "" } = await searchParams;

  const products: Product[] = await prisma.product.findMany({
    where: {
      title: {
        contains: search || "",
        mode: "insensitive",
      },
      ...(category && category !== "all" ? { category } : {}),
    },
    orderBy:
      sort === "asc"
        ? { price: "asc" }
        : sort === "desc"
          ? { price: "desc" }
          : { id: "desc" },
  });

  return (
    <main className="max-w-7xl mx-auto p-6 sm:p-10">
      <h1 className="mb-8 text-3xl font-bold text-gray-900">
        Our Products
      </h1>

      <p className="mb-6 text-gray-500">
        {products.length} product{products.length !== 1 ? "s" : ""} available
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {products.length === 0 ? (
          <p className="col-span-full text-center text-gray-500">
            No products found matching your search.
          </p>
        ) : (
          products.map((item) => (
            <ProductCard key={item.id} product={item} />
          ))
        )}
      </div>
    </main>
  );
}
