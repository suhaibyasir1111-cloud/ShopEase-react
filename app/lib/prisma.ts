import { PrismaClient } from "../generated/prisma/client.ts";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const isVercel = process.env.VERCEL === "1";
const databaseUrl = isVercel
  ? process.env.DATABASE_URL
  : process.env.LOCAL_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    isVercel
      ? "DATABASE_URL is required on Vercel."
      : "LOCAL_DATABASE_URL is required outside Vercel."
  );
}

const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: databaseUrl,
    }),
  });

if (!isVercel) {
  globalForPrisma.prisma = prisma;
}

export default prisma;