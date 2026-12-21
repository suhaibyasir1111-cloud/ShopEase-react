import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.VERCEL_URL ||
    "http://localhost:3000";
  const siteUrl = baseUrl.startsWith("http")
    ? baseUrl
    : `https://${baseUrl}`;

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin/", "/login", "/register", "/cart", "/orders"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
