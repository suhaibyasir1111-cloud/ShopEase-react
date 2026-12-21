import ProductListing from "@/components/product-listing";

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    category?: string;
    sort?: string;
  }>;
}) {
  return <ProductListing searchParams={searchParams} />;
}
