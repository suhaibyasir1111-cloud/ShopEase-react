import { MetadataRoute } from "next";
import prisma from "@/app/lib/prisma";

const baseUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.VERCEL_URL ||
  "http://localhost:3000";
const siteUrl = baseUrl.startsWith("http")
  ? baseUrl
  : `https://${baseUrl}`;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${siteUrl}/productss`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/cart`,
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/login`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${siteUrl}/register`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];

  let products: MetadataRoute.Sitemap = [];
  try {
    const allProducts = await prisma.product.findMany({
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    products = allProducts.map((product) => ({
      url: `${siteUrl}/products/${product.id}`,
      lastModified: product.createdAt,
      changeFrequency: "weekly",
      priority: 0.7,
    }));
  } catch {
    // Database may not be available at build time; static routes still apply.
  }

  return [...staticRoutes, ...products];
}
