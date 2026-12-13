import "dotenv/config";
import { defineConfig } from "prisma/config";

const isVercelBuild = process.env.VERCEL === "1";
const datasourceUrl = isVercelBuild
  ? process.env.DATABASE_URL
  : process.env.LOCAL_DATABASE_URL;

if (!datasourceUrl) {
  throw new Error(
    isVercelBuild
      ? "DATABASE_URL is required for Vercel builds."
      : "LOCAL_DATABASE_URL is required for local Prisma CLI commands."
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: datasourceUrl,
    shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"],
  },
});
