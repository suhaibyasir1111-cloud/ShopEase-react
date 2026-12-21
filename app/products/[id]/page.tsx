import { notFound } from "next/navigation";
import { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import prisma from "@/app/lib/prisma";
import ProductPurchaseForm from "@/components/product-purchase-form";

const baseUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.VERCEL_URL ||
  "http://localhost:3000";
const siteUrl = baseUrl.startsWith("http")
  ? baseUrl
  : `https://${baseUrl}`;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const productId = Number(id);

  let title = "Product";
  let description = "Quality products, secure checkout.";
  let image: string | undefined;
  if (Number.isInteger(productId) && productId > 0) {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { title: true, description: true, image: true },
    });
    if (product) {
      title = product.title;
      description = product.description;
      if (product.image) image = product.image;
    }
  }

  return {
    title: `${title} | ShopEase`,
    description,
    openGraph: {
      title: `${title} | ShopEase`,
      description,
      type: "website",
      ...(image ? { images: [{ url: image }] } : {}),
    },
    other: {
      canonical: `${siteUrl}/products/${productId}`,
    },
  };
}

type ProductView = {
  id: number;
  title: string;
  description: string;
  price: number;
  category: string;
  image: string;
  stock: number;
  createdAt: Date;
};

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const productId = Number(id);

  if (!Number.isInteger(productId) || productId <= 0) {
    notFound();
  }

  const product = (await prisma.product.findUnique({
    where: { id: productId },
  })) as ProductView | null;

  if (!product) {
    notFound();
  }

  const inStock = product.stock > 0;
  const lowStock = inStock && product.stock < 5;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name: product.title,
            description: product.description,
            image: product.image,
            category: product.category,
            offers: {
              "@type": "Offer",
              price: product.price,
              priceCurrency: "PKR",
              availability: inStock
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            },
          }),
        }}
      />
      <main className="max-w-7xl mx-auto p-6 sm:p-10 lg:p-16 min-h-screen">
      <nav className="mb-8 flex items-center gap-2 text-sm text-muted">
        <Link
          href="/productss"
          className="hover:underline focus-visible:underline focus-visible:outline-none"
        >
          Products
        </Link>
        <span aria-hidden="true">›</span>
        <span>{product.title}</span>
      </nav>

      <div className="lg:grid lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-6 space-y-6">
          <div className="relative h-[420px] w-full rounded-2xl border border-gray-200 bg-gray-50 overflow-hidden">
            {product.image ? (
              <Image
                src={product.image}
                alt={product.title}
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                className="object-contain"
              />
            ) : (
              <div className="h-full w-full flex items-center justify-center text-gray-400">
                No image available
              </div>
            )}
          </div>

          {inStock ? (
            <p className="text-sm text-green-700 font-medium">
              {lowStock
                ? `Only {product.stock} left in stock`
                : "In stock"}
            </p>
          ) : (
            <p className="text-sm text-red-700 font-medium">
              Out of stock
            </p>
          )}
        </div>

        <div className="lg:col-span-6 space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">
              {product.title}
            </h1>
            <p className="mt-2 text-base text-muted">
              {product.category}
            </p>
          </div>

          <div className="bg-gray-50 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">
              Price
            </h2>
            <p className="text-2xl font-bold text-gray-900">
              Rs. {product.price.toLocaleString()}
            </p>
          </div>

          <ProductPurchaseForm
            product={{
              id: product.id,
              title: product.title,
              price: product.price,
              image: product.image,
            }}
            maxQuantity={product.stock}
            inStock={inStock}
          />

          <div className="bg-gray-50 rounded-xl p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">
              Description
            </h2>
            <p className="text-gray-700 leading-relaxed">
              {product.description}
            </p>
          </div>
        </div>
      </div>
    </main>
    </>
  );
}
